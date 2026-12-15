package config

import "testing"

func TestLoad(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://localhost/example")
	t.Setenv("PORT", "")
	t.Setenv("BIND_ADDR", "127.0.0.1")
	t.Setenv("FAMILY_ORIGIN", "https://family.example/")
	t.Setenv("STAFF_ORIGIN", "https://staff.example")
	c, err := Load()
	if err != nil || c.Address != "127.0.0.1:3180" || c.FamilyOrigin != "https://family.example" {
		t.Fatal("unexpected config", err)
	}
	for key, val := range map[string]string{"DATABASE_URL": "", "PORT": "65536", "STAFF_ORIGIN": "http://staff.example", "FAMILY_ORIGIN": "https://family.example/path"} {
		t.Run(key, func(t *testing.T) {
			t.Setenv(key, val)
			if _, err := Load(); err == nil {
				t.Error("invalid setting accepted")
			}
		})
	}
}

func TestProductionOrigins(t *testing.T) {
	c := Config{StaffOrigin: "https://admin.example", FamilyOrigin: "http://family.example"}
	if c.ValidateProduction() == nil {
		t.Fatal("HTTP family origin accepted")
	}
	c.FamilyOrigin = "https://family.example"
	if err := c.ValidateProduction(); err != nil {
		t.Fatal(err)
	}
}
