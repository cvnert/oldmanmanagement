package identity

import (
	"errors"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

func HashPassword(p string) (string, error) {
	if utf8.RuneCountInString(p) < 8 || len(p) > 72 || strings.TrimSpace(p) == "" {
		return "", errors.New("请使用至少 8 个字符且不超过 72 字节的密码")
	}
	h, err := bcrypt.GenerateFromPassword([]byte(p), bcrypt.DefaultCost)
	return string(h), err
}
