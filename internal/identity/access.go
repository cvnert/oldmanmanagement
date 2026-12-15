package identity

type Actor struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Root     bool   `json:"root"`
	Site     int    `json:"-"`
	Role     string `json:"-"`
}

// Allows checks the role resolved for the requested community.
func (a Actor) Allows(required string) bool {
	switch required {
	case "user":
		return a.ID > 0
	case "plan":
		return a.Role == "caregiver" || a.Allows("staff")
	case "staff":
		return a.Role == "staff" || a.Role == "admin" || a.Role == "root"
	case "admin":
		return a.Role == "admin" || a.Role == "root"
	case "root":
		return a.Root && a.Role == "root"
	default:
		return false
	}
}
