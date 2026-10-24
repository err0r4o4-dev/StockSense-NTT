package application

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRetiredSimulationEndpointIsUnavailable(t *testing.T) {
	for _, subject := range []string{"", "retired-feature-owner"} {
		handler := New(nil, "", "", func(context.Context) string { return subject }).Handler()
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/api/v1/simulations", nil))
		if response.Code != http.StatusNotFound {
			t.Fatalf("retired endpoint: expected 404, got %d", response.Code)
		}
	}
}
