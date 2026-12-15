package config

import (
	"errors"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

func familyOrigin(port string) (string, bool) {
	if base := os.Getenv("FAMILY_ORIGIN"); base != "" {
		return strings.TrimRight(base, "/"), false
	}
	interfaces, _ := net.Interfaces()
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || strings.HasPrefix(iface.Name, "vEthernet") || strings.Contains(iface.Name, "VMware") {
			continue
		}
		addrs, _ := iface.Addrs()
		for _, addr := range addrs {
			ip, _, _ := net.ParseCIDR(addr.String())
			if ip.To4() != nil && ip.IsPrivate() {
				return "http://" + ip.String() + ":" + port, false
			}
		}
	}
	return "http://127.0.0.1:" + port, true
}

type Config struct {
	DatabaseURL, AdminPassword, Address, StaffOrigin, FamilyOrigin string
	Demo, LocalOnly                                                bool
}

func Load() (Config, error) {
	c := Config{DatabaseURL: os.Getenv("DATABASE_URL"), AdminPassword: os.Getenv("ADMIN_PASSWORD"), Demo: os.Getenv("DEMO") == "1", StaffOrigin: strings.TrimRight(os.Getenv("STAFF_ORIGIN"), "/")}
	if c.DatabaseURL == "" {
		return c, errors.New("请设置 DATABASE_URL")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "3180"
	}
	if n, err := strconv.Atoi(port); err != nil || n < 1 || n > 65535 {
		return c, errors.New("PORT 必须为 1 到 65535")
	}
	c.Address = net.JoinHostPort(os.Getenv("BIND_ADDR"), port)
	c.FamilyOrigin, c.LocalOnly = familyOrigin(port)
	if c.StaffOrigin != "" && !validOrigin(c.StaffOrigin, true) {
		return c, errors.New("STAFF_ORIGIN 必须是 HTTPS 源地址")
	}
	if !validOrigin(c.FamilyOrigin, false) {
		return c, errors.New("FAMILY_ORIGIN 必须是 HTTP 或 HTTPS 源地址")
	}
	return c, nil
}

func validOrigin(base string, secure bool) bool {
	u, err := url.Parse(base)
	return err == nil && u.Hostname() != "" && (u.Scheme == "https" || !secure && u.Scheme == "http") && base == u.Scheme+"://"+u.Host
}

func (c Config) ValidateProduction() error {
	if !validOrigin(c.StaffOrigin, true) || !validOrigin(c.FamilyOrigin, true) {
		return errors.New("生产模式需配置 HTTPS 的 STAFF_ORIGIN 和 FAMILY_ORIGIN")
	}
	return nil
}
