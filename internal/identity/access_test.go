package identity

import "testing"

func TestScopedAccess(t *testing.T) {
	for _, tc := range []struct {
		actor   Actor
		allowed map[string]bool
	}{
		{Actor{ID: 5, Role: "caregiver"}, map[string]bool{"user": true, "plan": true}},
		{Actor{ID: 1, Root: true}, map[string]bool{"user": true}},
		{Actor{ID: 2, Role: "staff"}, map[string]bool{"user": true, "plan": true, "staff": true}},
		{Actor{ID: 3, Role: "admin"}, map[string]bool{"user": true, "plan": true, "staff": true, "admin": true}},
		{Actor{ID: 4, Role: "root", Root: true}, map[string]bool{"user": true, "plan": true, "staff": true, "admin": true, "root": true}},
	} {
		for _, role := range []string{"user", "plan", "staff", "admin", "root", "unknown"} {
			if tc.actor.Allows(role) != tc.allowed[role] {
				t.Errorf("actor %d, permission %s", tc.actor.ID, role)
			}
		}
	}
}
