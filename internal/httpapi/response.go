package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func send(w http.ResponseWriter, v any) { _ = json.NewEncoder(w).Encode(v) }

func fail(w http.ResponseWriter, code int, msg string) {
	w.WriteHeader(code)
	send(w, map[string]string{"error": msg})
}

func dbError(w http.ResponseWriter, err error) {
	var pg *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		fail(w, 404, "档案或记录不存在")
	case errors.As(err, &pg) && pg.Code == "23P01":
		fail(w, 409, "工作人员此时段已有预约，请重新选择")
	case errors.As(err, &pg) && pg.Code == "23505":
		fail(w, 409, "数据重复，请检查后重试")
	case pg != nil && (strings.HasPrefix(pg.Code, "22") || strings.HasPrefix(pg.Code, "23")):
		fail(w, 400, "请检查填写的内容和长度")
	default:
		fail(w, 500, "数据库操作失败，请稍后重试")
	}
}
