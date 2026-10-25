// Package dailyforecast adapts private IAM-invoked Scheduler events. There is
// no HTTP endpoint or signed-in user impersonation in this execution path.
package dailyforecast

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"time"
)

func New(run func(context.Context, time.Time, bool) (any, error), clock func() time.Time) func(context.Context, json.RawMessage) (any, error) {
	return func(ctx context.Context, raw json.RawMessage) (any, error) {
		var event struct {
			Type        string `json:"type"`
			Preview     bool   `json:"preview"`
			ScheduledAt string `json:"scheduled_at"`
		}
		decoder := json.NewDecoder(bytes.NewReader(raw))
		decoder.DisallowUnknownFields()
		if len(raw) > 4096 || decoder.Decode(&event) != nil || decoder.Decode(&struct{}{}) != io.EOF || event.Type != "forecast.refresh" {
			return nil, errors.New("invalid daily forecast event")
		}
		now := clock().UTC()
		if event.ScheduledAt != "" {
			scheduled, err := time.Parse(time.RFC3339, event.ScheduledAt)
			if err != nil || !scheduled.UTC().Truncate(24*time.Hour).Equal(now.Truncate(24*time.Hour)) || scheduled.After(now.Add(time.Minute)) {
				return nil, errors.New("daily forecast event is outside the current UTC day")
			}
		}
		// Return before Lambda's hard deadline so failed work reaches its retry and
		// failure destination; completed per-series transactions survive the retry.
		if deadline, ok := ctx.Deadline(); ok {
			var cancel context.CancelFunc
			ctx, cancel = context.WithDeadline(ctx, deadline.Add(-10*time.Second))
			defer cancel()
		}
		return run(ctx, now, event.Preview)
	}
}
