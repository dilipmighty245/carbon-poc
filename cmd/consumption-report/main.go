// Command consumption-report reads JSONL captures written by cmd/mqtt-subscriber
// and prints validated interval consumption and, for electricity, Scope 2
// emissions. It is read-only and never contacts a broker.
package main

import (
	"bufio"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"

	"saurient-platform/internal/telemetry/consumption"
)

type record struct {
	ReceivedAt    time.Time `json:"received_at"`
	Topic         string    `json:"topic"`
	PayloadBase64 string    `json:"payload_base64"`
}

func main() {
	legacy := flag.Bool("legacy-profiles", false, "explicitly use historical review fixtures, not persisted facility mappings")
	country := flag.String("country", "IN", "ISO country code selecting the grid emission factor")
	flag.Parse()
	if flag.NArg() == 0 || !*legacy {
		fmt.Fprintln(os.Stderr, "usage: consumption-report -legacy-profiles [-country IN] capture.jsonl... (historical review only; use the API for configured facility calculations)")
		os.Exit(2)
	}
	profiles, factors := consumption.DefaultProfiles(), consumption.DefaultFactors()
	type key struct{ gw, dev string }
	samples := map[key][]consumption.Sample{}
	unknown := map[key]int{}
	var diag, bad int
	n := 0
	for _, path := range flag.Args() {
		f, err := os.Open(path)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 1<<20), 1<<20)
		for sc.Scan() {
			var rec record
			if json.Unmarshal(sc.Bytes(), &rec) != nil {
				bad++
				continue
			}
			payload, err := base64.StdEncoding.DecodeString(rec.PayloadBase64)
			if err != nil {
				bad++
				continue
			}
			parts := strings.Split(rec.Topic, "/")
			serial := ""
			if len(parts) >= 3 {
				serial = parts[2]
			}
			r, err := consumption.DecodeReading(payload, serial)
			switch {
			case err != nil:
				bad++
			case r.Diagnostic:
				diag++
			default:
				n++
				k := key{r.GatewaySerial, consumption.NormalizeDeviceID(r.DeviceID)}
				if _, ok := profiles.Lookup(k.gw, k.dev); !ok {
					unknown[k]++
					continue
				}
				n := len(samples[k])
				samples[k] = append(samples[k], consumption.Sample{
					MessageID: fmt.Sprintf("%s#%d", path, n), At: rec.ReceivedAt, CommOK: r.CommOK, Values: r.Values})
			}
		}
		f.Close()
	}
	fmt.Printf("meter readings: %d, gateway diagnostics: %d, undecodable: %d\n\n", n, diag, bad)

	keys := make([]key, 0, len(samples))
	for k := range samples {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i].gw+"/"+keys[i].dev < keys[j].gw+"/"+keys[j].dev })
	for _, k := range keys {
		p, _ := profiles.Lookup(k.gw, k.dev)
		fmt.Printf("== %s/%s  %s  [%s %s]\n", k.gw, k.dev, p.Kind, p.Description, p.Version)
		if p.Ignored {
			fmt.Printf("   ignored: %s (%d readings)\n\n", p.IgnoreReason, len(samples[k]))
			continue
		}
		res, err := consumption.ComputeIntervals(p, samples[k])
		if err != nil {
			fmt.Println("  ", err)
			continue
		}
		counts := map[consumption.Status]int{}
		var qty float64
		for _, iv := range res.Intervals {
			counts[iv.Status]++
			if iv.Status == consumption.StatusOK {
				qty += iv.Quantity
			}
		}
		span := time.Duration(0)
		if len(res.Intervals) > 0 {
			span = res.Intervals[len(res.Intervals)-1].End.Sub(res.Intervals[0].Start)
		}
		fmt.Printf("   readings=%d intervals=%d span=%s skipped(comm=%d missing=%d) status=%v\n",
			len(samples[k]), len(res.Intervals), span.Round(time.Second), res.SkippedComm, res.SkippedMissing, counts)
		fmt.Printf("   valid quantity: %.3f %s\n", qty, unitOf(res))
		for _, iv := range res.Intervals {
			if iv.Status != consumption.StatusOK {
				fmt.Printf("   excluded %s..%s %s: %s\n", iv.Start.Format("15:04:05"), iv.End.Format("15:04:05"), iv.Status, iv.Reason)
			}
		}
		if p.Kind == consumption.KindElectricity {
			calc, err := consumption.CalculateElectricity(p, res.Intervals, factors, *country)
			if err != nil {
				fmt.Println("   emissions:", err)
			} else {
				fmt.Printf("   emissions: %.3f kg CO2 (%s only) from %.3f kWh, complete=%v\n", calc.KgCO2, calc.GasCoverage, calc.CountedKWh, calc.Complete)
				for _, u := range calc.FactorsUsed {
					fmt.Printf("   factor %s = %.3f kg/kWh [%s, extrapolated=%v]\n", u.FactorID, u.KgPerKWh, u.Status, u.Extrapolated)
				}
				for _, w := range calc.Warnings {
					fmt.Println("   note:", w)
				}
			}
		}
		fmt.Println()
	}
	for k, c := range unknown {
		fmt.Printf("no profile for %s/%s (%d readings): not used\n", k.gw, k.dev, c)
	}
}

func unitOf(r consumption.Result) string {
	if len(r.Intervals) > 0 {
		return r.Intervals[0].Unit
	}
	return ""
}
