package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

type actor struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Root     bool   `json:"root"`
	Site     int    `json:"-"`
	Role     string `json:"-"`
}

func hashPassword(p string) (string, error) {
	if utf8.RuneCountInString(p) < 8 || len(p) > 72 || strings.TrimSpace(p) == "" {
		return "", errors.New("请使用至少 8 个字符且不超过 72 字节的密码")
	}
	h, err := bcrypt.GenerateFromPassword([]byte(p), bcrypt.DefaultCost)
	return string(h), err
}

// Only initialize accounts in an empty installation. Restarts never overwrite grants.
func bootstrap(ctx context.Context, tx pgx.Tx, demo bool, password string) error {
	if _, err := tx.Exec(ctx, "LOCK TABLE community.accounts IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return err
	}
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM community.accounts)").Scan(&exists); err != nil || exists {
		return err
	}
	if password == "" {
		return errors.New("首次启动请设置 ADMIN_PASSWORD")
	}
	create := func(login, name string, root bool) error {
		hash, err := hashPassword(password)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO community.accounts(username,name,password_hash,root) VALUES($1,$2,$3,$4)", login, name, hash, root)
		return err
	}
	if err := create("admin", "平台管理员", true); err != nil {
		return err
	}
	if !demo {
		return nil
	}
	if err := create("manager", "陈主任", false); err != nil {
		return err
	}
	if err := create("staff", "林社工", false); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO community.sites(name) VALUES('阳光社区'),('幸福社区') ON CONFLICT DO NOTHING;
 INSERT INTO community.memberships(account,site,role)
 SELECT a.id,s.id, CASE WHEN a.username='manager' THEN 'admin' ELSE 'staff' END
 FROM community.accounts a CROSS JOIN community.sites s
 WHERE (a.username='manager' AND s.name='松柏社区') OR (a.username='staff' AND s.name IN ('松柏社区','阳光社区'));
 INSERT INTO community.residents(name,sex,age,area,living,registered,avatar,site)
 SELECT '方月琴','女',72,'阳光新村','独居',current_date-16,3,id FROM community.sites WHERE name='阳光社区';`)
	return err
}

func digest(token string) []byte { sum := sha256.Sum256([]byte(token)); return sum[:] }
func cookie(w http.ResponseWriter, token string, seconds int) {
	http.SetCookie(w, &http.Cookie{Name: "anyi_session", Value: token, Path: "/api", HttpOnly: true, Secure: os.Getenv("STAFF_ORIGIN") != "", SameSite: http.SameSiteStrictMode, MaxAge: seconds})
}
func (s server) login(w http.ResponseWriter, r *http.Request) {
	var in struct{ Username, Password string }
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请输入账号和密码")
		return
	}
	var hash string
	var id int
	ctx := r.Context()
	err := s.db.QueryRow(ctx, "SELECT id,password_hash FROM community.accounts WHERE username=$1 AND enabled", strings.ToLower(strings.TrimSpace(in.Username))).Scan(&id, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		dbError(w, err)
		return
	}
	if err != nil || bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		fail(w, 401, "账号或密码错误，或账号已停用")
		return
	}
	token := rand.Text()
	tag, err := s.db.Exec(ctx, `WITH expired AS (DELETE FROM community.sessions WHERE expires<=now())
 INSERT INTO community.sessions(digest,account,expires) SELECT $1,id,now()+interval '12 hours' FROM community.accounts WHERE id=$2 AND enabled AND password_hash=$3`, digest(token), id, hash)
	if err != nil {
		dbError(w, err)
		return
	}
	if tag.RowsAffected() != 1 {
		fail(w, 401, "账号已变更，请重新登录")
		return
	}
	cookie(w, token, 43200)
	send(w, true)
}
func (s server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("anyi_session"); err == nil {
		if _, err = s.db.Exec(r.Context(), "DELETE FROM community.sessions WHERE digest=$1", digest(c.Value)); err != nil {
			dbError(w, err)
			return
		}
	}
	cookie(w, "", -1)
	send(w, true)
}

func (s server) me(w http.ResponseWriter, r *http.Request) {
	var sites json.RawMessage
	err := s.db.QueryRow(r.Context(), `SELECT coalesce(json_agg(json_build_object('id',s.id,'name',s.name,'role',CASE WHEN $2 THEN 'root' ELSE m.role END) ORDER BY s.id),'[]')
 FROM community.sites s LEFT JOIN community.memberships m ON m.site=s.id AND m.account=$1 WHERE $2 OR m.account IS NOT NULL`, s.user.ID, s.user.Root).Scan(&sites)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]any{"user": s.user, "sites": sites})
}

// A write and its audit entry are committed together, before replying to the browser.
type pending struct {
	bytes.Buffer
	status  int
	headers http.Header
}

func (p *pending) Header() http.Header  { return p.headers }
func (p *pending) WriteHeader(code int) { p.status = code }

type handler func(server, http.ResponseWriter, *http.Request)

func (s server) protect(required, action string, fn handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		app := s
		ctx := r.Context()
		c, err := r.Cookie("anyi_session")
		if err != nil {
			fail(w, 401, "请登录")
			return
		}
		var tx pgx.Tx
		if action != "" {
			tx, err = s.db.Begin(ctx)
			if err != nil {
				dbError(w, err)
				return
			}
			defer tx.Rollback(ctx)
			app.db = tx
		}
		u := &app.user
		u.Site, _ = strconv.Atoi(r.Header.Get("X-Community"))
		err = app.db.QueryRow(ctx, `SELECT a.id,a.username,a.name,a.root,
   coalesce((SELECT CASE WHEN a.root THEN 'root' ELSE m.role END FROM community.sites s
   LEFT JOIN community.memberships m ON m.site=s.id AND m.account=a.id WHERE s.id=$2),'')
   FROM community.sessions t JOIN community.accounts a ON t.account=a.id
   WHERE t.digest=$1 AND t.expires>now() AND a.enabled`, digest(c.Value), u.Site).Scan(&u.ID, &u.Username, &u.Name, &u.Root, &u.Role)
		if errors.Is(err, pgx.ErrNoRows) {
			fail(w, 401, "登录已失效，请重新登录")
			return
		}
		if err != nil {
			dbError(w, err)
			return
		}
		if required != "user" && (u.Role == "" || required == "admin" && u.Role == "staff" || required == "root" && !u.Root) {
			fail(w, 403, "没有此社区的操作权限")
			return
		}
		if tx == nil {
			fn(app, w, r)
			return
		}
		result := &pending{status: 200, headers: w.Header()}
		fn(app, result, r)
		if result.status < 400 {
			var target struct{ ID int }
			_ = json.Unmarshal(result.Bytes(), &target)
			if target.ID == 0 {
				target.ID, _ = strconv.Atoi(r.PathValue("id"))
			}
			site := u.Site
			if required == "user" || required == "root" {
				site = 0
			}
			_, err = tx.Exec(ctx, "INSERT INTO community.audit(actor,site,action,target) VALUES($1,nullif($2,0),$3,nullif($4,0))", u.ID, site, action, target.ID)
			if err == nil {
				err = tx.Commit(ctx)
			}
			if err != nil {
				dbError(w, err)
				return
			}
		}
		w.WriteHeader(result.status)
		_, _ = w.Write(result.Bytes())
	}
}
