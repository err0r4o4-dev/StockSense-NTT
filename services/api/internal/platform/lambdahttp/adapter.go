package lambdahttp

import (
	"bytes"
	"context"
	"encoding/base64"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/aws/aws-lambda-go/events"
)

type response struct {
	headers http.Header
	body    bytes.Buffer
	status  int
}

func (response *response) Header() http.Header { return response.headers }
func (response *response) WriteHeader(status int) {
	if response.status == 0 {
		response.status = status
	}
}
func (response *response) Write(body []byte) (int, error) {
	if response.status == 0 {
		response.status = 200
	}
	return response.body.Write(body)
}

func New(handler http.Handler) func(context.Context, events.APIGatewayV2HTTPRequest) (events.APIGatewayV2HTTPResponse, error) {
	return func(ctx context.Context, event events.APIGatewayV2HTTPRequest) (events.APIGatewayV2HTTPResponse, error) {
		body := []byte(event.Body)
		if event.IsBase64Encoded {
			decoded, err := base64.StdEncoding.DecodeString(event.Body)
			if err != nil {
				return events.APIGatewayV2HTTPResponse{StatusCode: 400, Body: `{"error":{"code":"invalid_body","message":"Invalid request encoding."}}`}, nil
			}
			body = decoded
		}
		path := event.RawPath
		if path == "" {
			path = "/"
		}
		target := url.URL{Scheme: "https", Host: event.RequestContext.DomainName, Path: path, RawQuery: event.RawQueryString}
		request, err := http.NewRequestWithContext(ctx, event.RequestContext.HTTP.Method, target.String(), bytes.NewReader(body))
		if err != nil {
			return events.APIGatewayV2HTTPResponse{StatusCode: 400}, nil
		}
		for name, value := range event.Headers {
			request.Header.Set(name, value)
		}
		if len(event.Cookies) > 0 {
			request.Header.Set("Cookie", strings.Join(event.Cookies, "; "))
		}
		request.RemoteAddr = event.RequestContext.HTTP.SourceIP
		output := &response{headers: make(http.Header)}
		handler.ServeHTTP(output, request)
		if output.status == 0 {
			output.status = 200
		}
		result := events.APIGatewayV2HTTPResponse{StatusCode: output.status, Headers: map[string]string{}, Cookies: output.headers.Values("Set-Cookie"), Body: output.body.String()}
		for name, values := range output.headers {
			if strings.EqualFold(name, "Set-Cookie") {
				continue
			}
			result.Headers[name] = strings.Join(values, ",")
		}
		if !utf8.Valid(output.body.Bytes()) {
			result.IsBase64Encoded = true
			result.Body = base64.StdEncoding.EncodeToString(output.body.Bytes())
		}
		return result, nil
	}
}
