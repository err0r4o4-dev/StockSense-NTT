package application

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
)

type bufferedOnlyWriter struct {
	header http.Header
	status int
}

func (writer *bufferedOnlyWriter) Header() http.Header         { return writer.header }
func (writer *bufferedOnlyWriter) WriteHeader(status int)      { writer.status = status }
func (writer *bufferedOnlyWriter) Write(_ []byte) (int, error) { return 0, nil }

func TestRealtimeSSERefusesBufferedWriterBeforeDatabaseAccess(t *testing.T) {
	handler := New(nil, "", "", func(context.Context) string { return "subject-1" }).Handler()
	request := httptest.NewRequest(http.MethodGet, "/api/v1/realtime", nil)
	request.Header.Set("X-Organization-ID", "00000000-0000-4000-8000-000000000001")
	request.Header.Set("Accept", "text/event-stream")
	response := &bufferedOnlyWriter{header: make(http.Header)}
	handler.ServeHTTP(response, request)
	if response.status != http.StatusNotImplemented {
		t.Fatalf("buffered SSE status = %d, want 501", response.status)
	}
}

func TestRealtimeRequiresAuthenticatedSubjectBeforeDatabaseAccess(t *testing.T) {
	handler := New(nil, "", "", func(context.Context) string { return "" }).Handler()
	request := httptest.NewRequest(http.MethodGet, "/api/v1/realtime", nil)
	request.Header.Set("X-Organization-ID", "00000000-0000-4000-8000-000000000001")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status = %d, want 401; body=%s", response.Code, response.Body.String())
	}
}

func TestRealtimeValidatesOrganizationBeforeDatabaseAccess(t *testing.T) {
	handler := New(nil, "", "", func(context.Context) string { return "subject-1" }).Handler()
	request := httptest.NewRequest(http.MethodGet, "/api/v1/realtime", nil)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusUnprocessableEntity {
		t.Fatalf("missing organization status = %d, want 422; body=%s", response.Code, response.Body.String())
	}
}

func TestRealtimeStreamEmitsOnlyStatusOnReauthenticationDenial(t *testing.T) {
	for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			api := New(nil, "", "", func(context.Context) string { return "subject-1" })
			api.SetStreamReauthenticator(func(*http.Request, string) int { return status })
			request := httptest.NewRequest(http.MethodGet, "/api/v1/realtime", nil)
			response := httptest.NewRecorder()
			api.streamRealtime(response, request, response, "00000000-0000-4000-8000-000000000001", "subject-1")
			want := "event: access-denied\ndata: {\"status\":" + strconv.Itoa(status) + "}\n\n"
			if response.Body.String() != want {
				t.Fatalf("access-denied frame = %q, want %q", response.Body.String(), want)
			}
		})
	}
}

func TestUnknownMutationPathsDoNotInferBranchAudienceFromPayload(t *testing.T) {
	if knownBranchMutation("/api/v1/branches") {
		t.Fatal("branch administration must remain all-audience only")
	}
	for _, path := range []string{
		"/api/v1/inventory/adjustments", "/api/v1/inventory/snapshots", "/api/v1/transfers/00000000-0000-4000-8000-000000000001/receive",
		"/api/v1/replenishments/00000000-0000-4000-8000-000000000001/confirm", "/api/v1/purchase-orders/00000000-0000-4000-8000-000000000001/receive",
		"/api/v1/sales/import", "/api/v1/forecasts",
	} {
		if !knownBranchMutation(path) {
			t.Errorf("known branch mutation path %q not recognized", path)
		}
	}
}
