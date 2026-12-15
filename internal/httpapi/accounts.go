package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"anyi/internal/identity"
)

func (s server) site(w http.ResponseWriter, r *http.Request) {
	var in struct{ Name string }
	if json.NewDecoder(r.Body).Decode(&in) != nil || strings.TrimSpace(in.Name) == "" {
		fail(w, 400, "请输入社区名称")
		return
	}
	args := []any{strings.TrimSpace(in.Name)}
	sql := "INSERT INTO community.sites(name) VALUES($1) RETURNING id"
	if r.Method == "PUT" {
		sql = "UPDATE community.sites SET name=$1 WHERE id=$2 RETURNING id"
		id, _ := strconv.Atoi(r.PathValue("id"))
		args = append(args, id)
	}
	var id int
	if err := s.db.QueryRow(r.Context(), sql, args...).Scan(&id); err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"id": id})
}

func (s server) password(w http.ResponseWriter, r *http.Request) {
	var in struct{ Old, Password string }
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请输入密码")
		return
	}
	ctx := r.Context()
	var old string
	if err := s.db.QueryRow(ctx, "SELECT password_hash FROM community.accounts WHERE id=$1 FOR UPDATE", s.user.ID).Scan(&old); err != nil {
		dbError(w, err)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(old), []byte(in.Old)) != nil {
		fail(w, 400, "原密码不正确")
		return
	}
	hash, err := identity.HashPassword(in.Password)
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	if _, err = s.db.Exec(ctx, "UPDATE community.accounts SET password_hash=$1 WHERE id=$2", hash, s.user.ID); err != nil {
		dbError(w, err)
		return
	}
	if _, err = s.db.Exec(ctx, "DELETE FROM community.sessions WHERE account=$1", s.user.ID); err != nil {
		dbError(w, err)
		return
	}
	s.cookie(w, "", -1)
	send(w, true)
}

func (s server) accounts(w http.ResponseWriter, r *http.Request) {
	var data json.RawMessage
	err := s.db.QueryRow(r.Context(), `SELECT coalesce(json_agg(row ORDER BY id),'[]') FROM (
 SELECT id,name,username,enabled,coalesce((SELECT json_object_agg(site,role) FROM community.memberships m
 WHERE m.account=a.id AND ($1 OR m.site=$2)),'{}') AS grants
 FROM community.accounts a WHERE NOT root AND ($1 OR EXISTS(SELECT FROM community.memberships WHERE account=a.id AND site=$2))
 ) row`, s.user.Root, s.user.Site).Scan(&data)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, data)
}

func (s server) saveAccount(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name, Username, Password string
		Enabled                  bool
		Grants                   map[int]string
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.Username) == "" {
		fail(w, 400, "请输入姓名和账号")
		return
	}
	if !s.user.Root {
		in.Grants = map[int]string{s.user.Site: "staff"}
		in.Enabled = true
	}
	var err error
	var hash string
	if r.Method == "POST" || in.Password != "" {
		hash, err = identity.HashPassword(in.Password)
		if err != nil {
			fail(w, 400, err.Error())
			return
		}
	}
	ctx := r.Context()
	var id int
	name := strings.TrimSpace(in.Name)
	login := strings.ToLower(strings.TrimSpace(in.Username))
	if r.Method == "POST" {
		err = s.db.QueryRow(ctx, `INSERT INTO community.accounts(name,username,password_hash,enabled) VALUES($1,$2,$3,$4) RETURNING id`, name, login, hash, in.Enabled).Scan(&id)
	} else {
		id, _ = strconv.Atoi(r.PathValue("id"))
		err = s.db.QueryRow(ctx, `UPDATE community.accounts SET name=$1,username=$2,enabled=$3,
  password_hash=coalesce(nullif($4,''),password_hash) WHERE id=$5 AND NOT root RETURNING id`, name, login, in.Enabled, hash, id).Scan(&id)
		if err == nil && (!in.Enabled || hash != "") {
			_, err = s.db.Exec(ctx, "DELETE FROM community.sessions WHERE account=$1", id)
		}
		if err == nil {
			_, err = s.db.Exec(ctx, "DELETE FROM community.memberships WHERE account=$1", id)
		}
	}
	if err != nil {
		dbError(w, err)
		return
	}
	for site, role := range in.Grants {
		if _, err = s.db.Exec(ctx, "INSERT INTO community.memberships(account,site,role) VALUES($1,$2,$3)", id, site, role); err != nil {
			dbError(w, err)
			return
		}
	}
	send(w, map[string]int{"id": id})
}

func (s server) member(w http.ResponseWriter, r *http.Request) {
	var id int
	if r.Method == "DELETE" {
		id, _ = strconv.Atoi(r.PathValue("id"))
		res, err := s.db.Exec(r.Context(), "DELETE FROM community.memberships WHERE account=$1 AND site=$2 AND role='staff'", id, s.user.Site)
		if err != nil {
			dbError(w, err)
			return
		}
		if res.RowsAffected() == 0 {
			fail(w, 404, "仅可移出本社区工作人员")
			return
		}
	} else {
		var in struct{ Username string }
		if json.NewDecoder(r.Body).Decode(&in) != nil {
			fail(w, 400, "请输入账号")
			return
		}
		err := s.db.QueryRow(r.Context(), `INSERT INTO community.memberships(account,site,role)
  SELECT id,$1,'staff' FROM community.accounts WHERE username=$2 AND enabled AND NOT root RETURNING account`, s.user.Site, strings.ToLower(strings.TrimSpace(in.Username))).Scan(&id)
		if err != nil {
			fail(w, 400, "账号不存在、已停用或已在本社区")
			return
		}
	}
	send(w, map[string]int{"id": id})
}

func (s server) audit(w http.ResponseWriter, r *http.Request) {
	var data json.RawMessage
	err := s.db.QueryRow(r.Context(), `SELECT coalesce(json_agg(e),'[]') FROM (
 SELECT l.id,a.name,a.username,action,target,s.name AS site,to_char(created AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS') AS time
 FROM community.audit l JOIN community.accounts a ON l.actor=a.id LEFT JOIN community.sites s ON l.site=s.id
 WHERE $1 OR l.site=$2 ORDER BY l.id DESC LIMIT 100) e`, s.user.Root, s.user.Site).Scan(&data)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, data)
}
