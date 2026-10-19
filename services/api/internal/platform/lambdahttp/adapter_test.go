package lambdahttp

import (
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"testing"

	"github.com/aws/aws-lambda-go/events"
)

func TestV2BridgePreservesCookiesQueryBodyAndHeaders(t *testing.T) {
	handler := New(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		cookie, err := request.Cookie("stocksense_session")
		if err != nil || cookie.Value != "opaque" {
			t.Fatal("cookie lost")
		}
		if request.URL.Query().Get("branch") != "branch one" {
			t.Fatal("query lost")
		}
		body, _ := io.ReadAll(request.Body)
		if string(body) != `{"test":true}` {
			t.Fatalf("body %q", body)
		}
		writer.Header().Add("Set-Cookie", "one=1; HttpOnly")
		writer.Header().Add("Set-Cookie", "two=2; HttpOnly")
		writer.Header().Set("Content-Type", "application/json")
		writer.WriteHeader(201)
		_, _ = writer.Write([]byte(`{"ok":true}`))
	}))
	response, err := handler(context.Background(), events.APIGatewayV2HTTPRequest{RawPath: "/api/v1/products", RawQueryString: "branch=branch%20one", Cookies: []string{"stocksense_session=opaque"}, Body: base64.StdEncoding.EncodeToString([]byte(`{"test":true}`)), IsBase64Encoded: true, RequestContext: events.APIGatewayV2HTTPRequestContext{DomainName: "api.example.test", HTTP: events.APIGatewayV2HTTPRequestContextHTTPDescription{Method: "POST"}}})
	if err != nil || response.StatusCode != 201 || len(response.Cookies) != 2 || response.Body != `{"ok":true}` {
		t.Fatalf("response %+v err %v", response, err)
	}
}
