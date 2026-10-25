package dailyforecast

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestHandlerRejectsUntrustedEventShapes(t *testing.T) {
	now := time.Date(2026, 10, 25, 0, 15, 0, 0, time.UTC)
	calls := 0
	handler := New(func(context.Context, time.Time, bool) (any, error) { calls++; return nil, nil }, func() time.Time { return now })
	for _, event := range []string{`{}`, `{"type":"unknown"}`, `{"type":"forecast.refresh","organization_id":"x"}`, `{"type":"forecast.refresh","scheduled_at":"2026-10-24T00:15:00Z"}`, `{"type":"forecast.refresh","preview":"yes"}`} {
		if _, err := handler(context.Background(), json.RawMessage(event)); err == nil {
			t.Errorf("accepted invalid event %s", event)
		}
	}
	if calls != 0 {
		t.Fatal("invalid event ran analysis")
	}
}

func TestHandlerPropagatesPreviewAndRetryableFailure(t *testing.T) {
	now := time.Date(2026, 10, 25, 0, 15, 0, 0, time.UTC)
	expected := errors.New("retry")
	handler := New(func(ctx context.Context, at time.Time, preview bool) (any, error) {
		if !at.Equal(now) || !preview {
			t.Fatal("wrong analysis day or preview")
		}
		return nil, expected
	}, func() time.Time { return now })
	_, err := handler(context.Background(), json.RawMessage(`{"type":"forecast.refresh","preview":true,"scheduled_at":"2026-10-25T00:15:00Z"}`))
	if !errors.Is(err, expected) {
		t.Fatalf("failure swallowed: %v", err)
	}
}
