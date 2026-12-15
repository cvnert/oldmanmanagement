package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"

	"anyi/internal/family"
)

func (s server) share(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(r.PathValue("id"))
	if r.Method == "DELETE" {
		found, err := family.Revoke(r.Context(), s.db, s.user.Site, id)
		if err == nil && !found {
			fail(w, 404, "未找到档案")
			return
		}
		if err != nil {
			dbError(w, err)
			return
		}
		send(w, map[string]bool{"ok": true})
		return
	}
	token, err := family.Issue(r.Context(), s.db, s.user.Site, id)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]any{"url": s.origin + "/family#" + token, "localOnly": s.localOnly})
}

// The family view only reads the allowlisted fields for one active token.
func (s server) family(w http.ResponseWriter, r *http.Request) {
	var input struct{ Token string }

	if json.NewDecoder(r.Body).Decode(&input) != nil {
		fail(w, 400, "请重新扫码")
		return
	}
	result, err := family.View(r.Context(), s.db, input.Token)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "此二维码已失效，请联系社区重新获取。")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, result)
}
