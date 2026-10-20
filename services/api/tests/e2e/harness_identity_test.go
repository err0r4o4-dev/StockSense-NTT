package e2e

import "testing"

func TestFixtureSubjectsAreExplicitlyAllowlisted(t *testing.T) {
	for _, hint := range []string{"", "browser-e2e-user", "browser-e2e-viewer", "browser-e2e-operator"} {
		subject, allowed := fixtureSubject(hint)
		expected := hint
		if expected == "" {
			expected = "browser-e2e-user"
		}
		if !allowed || subject != expected {
			t.Fatalf("fixture identity %q resolved to %q (allowed=%t)", hint, subject, allowed)
		}
	}
	for _, hint := range []string{"administrator", " browser-e2e-user", "browser-e2e-user ", "BROWSER-E2E-USER", "arbitrary-subject"} {
		if subject, allowed := fixtureSubject(hint); allowed || subject != "" {
			t.Fatalf("unknown identity %q resolved to %q (allowed=%t)", hint, subject, allowed)
		}
	}
}
