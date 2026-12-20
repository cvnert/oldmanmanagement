package care

import (
	"strings"
	"time"
)

var Beijing = time.FixedZone("CST", 8*3600)

func validDate(layout, v string) bool {
	t, err := time.ParseInLocation(layout, v, Beijing)
	return err == nil && !t.After(time.Now()) && t.Year() > 0
}

type Person struct {
	Tags                                                          []string
	Name, Sex, Area, Living, Registered, Contact, Phone, Birthday string
	Age                                                           int
}

func (p Person) Valid() bool {
	return (p.Birthday == "" || validDate(time.DateOnly, p.Birthday)) && strings.TrimSpace(p.Name) != "" && strings.TrimSpace(p.Area) != "" && validDate(time.DateOnly, p.Registered)
}

type Entry struct {
	Resident              int
	Kind, Title, Body, At string
	Visible               bool
}

func (e Entry) Valid() bool {
	return strings.TrimSpace(e.Title) != "" && strings.TrimSpace(e.Body) != "" && validDate("2006-01-02T15:04", e.At)
}
