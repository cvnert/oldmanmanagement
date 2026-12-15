package main

import (
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

//go:embed demo.sql
var seed string

type server struct {
	user actor
	db   interface {
		Begin(context.Context) (pgx.Tx, error)
		QueryRow(context.Context, string, ...any) pgx.Row
		Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	}
	origin    string
	localOnly bool
}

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

func main() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("请设置 DATABASE_URL 或使用 npm run demo")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		log.Fatal("请检查 DATABASE_URL 格式")
	}
	defer db.Close()
	sql := schema
	if os.Getenv("DEMO") == "1" {
		sql += "\n" + seed
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, sql); err == nil {
		err = bootstrap(ctx, tx, os.Getenv("DEMO") == "1", os.Getenv("ADMIN_PASSWORD"))
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		log.Fatal(err)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "3180"
	}
	base, local := familyOrigin(port)
	app := server{db: db, origin: base, localOnly: local}
	srv := http.Server{Addr: net.JoinHostPort(os.Getenv("BIND_ADDR"), port), Handler: app.routes(), ReadTimeout: 10 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second}
	log.Println("安颐照护 http://localhost:"+port, "家属页", base)
	log.Fatal(srv.ListenAndServe())
}

func (s server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("GET /api/me", s.protect("user", "", server.me))
	mux.HandleFunc("PUT /api/password", s.protect("user", "修改密码", server.password))
	mux.HandleFunc("GET /api/accounts", s.protect("admin", "", server.accounts))
	mux.HandleFunc("POST /api/accounts", s.protect("admin", "新建账号", server.saveAccount))
	mux.HandleFunc("PUT /api/accounts/{id}", s.protect("root", "修改账号与授权", server.saveAccount))
	mux.HandleFunc("POST /api/members", s.protect("admin", "添加工作人员", server.member))
	mux.HandleFunc("DELETE /api/members/{id}", s.protect("admin", "移出工作人员", server.member))
	mux.HandleFunc("POST /api/sites", s.protect("root", "新增社区", server.site))
	mux.HandleFunc("GET /api/sites/template", s.protect("root", "", server.siteTemplate))
	mux.HandleFunc("POST /api/sites/preview", s.protect("root", "", server.previewSites))
	mux.HandleFunc("POST /api/sites/import", s.protect("root", "批量导入社区", server.importSites))
	mux.HandleFunc("PUT /api/sites/{id}", s.protect("root", "修改社区", server.site))
	mux.HandleFunc("GET /api/audit", s.protect("admin", "", server.audit))
	mux.HandleFunc("GET /api/data", s.protect("staff", "", server.data))
	mux.HandleFunc("GET /api/people/template", s.protect("staff", "", server.peopleTemplate))
	mux.HandleFunc("POST /api/people/preview", s.protect("staff", "", server.previewPeople))
	mux.HandleFunc("POST /api/people/import", s.protect("staff", "批量导入长者档案", server.importPeople))
	mux.HandleFunc("POST /api/people", s.protect("staff", "新建档案", server.person))
	mux.HandleFunc("PUT /api/people/{id}", s.protect("staff", "修改档案", server.person))
	mux.HandleFunc("POST /api/entries", s.protect("staff", "新增服务记录", server.entry))
	mux.HandleFunc("PUT /api/entries/{id}", s.protect("staff", "修改服务记录", server.entry))
	mux.HandleFunc("POST /api/share/{id}", s.protect("staff", "查看家属码", server.share))
	mux.HandleFunc("DELETE /api/share/{id}", s.protect("staff", "停用家属码", server.share))
	mux.HandleFunc("POST /api/family", s.family)
	mux.HandleFunc("GET /family", func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, "dist/index.html") })
	mux.Handle("GET /", http.FileServer(http.Dir("dist")))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.Contains(r.URL.EscapedPath(), "%") {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			if r.URL.Path != "/api/family" && !isStaff(r) {
				fail(w, 403, "请从指定管理端访问。家属请扫描专属二维码。")
				return
			}
			if r.Method != "GET" && strings.Split(r.Header.Get("Content-Type"), ";")[0] != "application/json" {
				fail(w, 415, "请求格式错误")
				return
			}
			limit := int64(48 << 10)
			switch r.URL.Path {
			case "/api/sites/preview", "/api/people/preview", "/api/people/import":
				limit = 3 << 20
			case "/api/sites/import":
				limit = 256 << 10
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		mux.ServeHTTP(w, r)
	})
}

func isStaff(r *http.Request) bool {
	peer, _, _ := net.SplitHostPort(r.RemoteAddr)
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	origin := r.Header.Get("Origin")
	if base := os.Getenv("STAFF_ORIGIN"); base != "" {
		return strings.HasPrefix(base, "https://") && base == "https://"+r.Host && (origin == "" || origin == base) && r.Header.Get("Sec-Fetch-Site") != "cross-site"
	}
	return net.ParseIP(peer).IsLoopback() && (host == "localhost" || host == "127.0.0.1" || host == "::1") &&
		(origin == "" || origin == "http://"+r.Host) && r.Header.Get("Sec-Fetch-Site") != "cross-site"
}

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
	case errors.As(err, &pg) && pg.Code == "23505":
		fail(w, 409, "数据重复，请检查后重试")
	case pg != nil && (strings.HasPrefix(pg.Code, "22") || strings.HasPrefix(pg.Code, "23")):
		fail(w, 400, "请检查填写的内容和长度")
	default:
		fail(w, 500, "数据库操作失败，请稍后重试")
	}
}

func (s server) data(w http.ResponseWriter, r *http.Request) {
	var result json.RawMessage
	err := s.db.QueryRow(r.Context(), `
    SELECT json_build_object(
      'people',coalesce((SELECT json_agg(p ORDER BY id) FROM
        (SELECT id,name,sex,age,area,living,registered,contact,phone,avatar FROM community.residents WHERE site=$1) p),'[]'),
      'entries',coalesce((SELECT json_agg(e ORDER BY at DESC,id DESC) FROM
        (SELECT id,resident,kind,title,body,author,to_char(at,'YYYY-MM-DD"T"HH24:MI') AS at,visible FROM community.entries WHERE resident IN (SELECT id FROM community.residents WHERE site=$1)) e),'[]'))`, s.user.Site).Scan(&result)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, result)
}

var china = time.FixedZone("CST", 8*3600)

func validDate(layout, v string) bool {
	t, err := time.ParseInLocation(layout, v, china)
	return err == nil && !t.After(time.Now()) && t.Year() > 0
}

func (s server) person(w http.ResponseWriter, r *http.Request) {
	var p struct {
		Name, Sex, Area, Living, Registered, Contact, Phone string
		Age                                                 int
	}
	if json.NewDecoder(r.Body).Decode(&p) != nil || strings.TrimSpace(p.Name) == "" || strings.TrimSpace(p.Area) == "" || !validDate("2006-01-02", p.Registered) {
		fail(w, 400, "请检查长者信息，建档日期不能晚于今天")
		return
	}
	args := []any{strings.TrimSpace(p.Name), p.Sex, p.Age, strings.TrimSpace(p.Area), p.Living, p.Registered, p.Contact, p.Phone, s.user.Site}
	sql := "INSERT INTO community.residents(name,sex,age,area,living,registered,contact,phone,site) VALUES($1,$2,$3,$4,$5,$6::text::date,$7,$8,$9) RETURNING id"
	if r.Method == "PUT" {
		id, _ := strconv.Atoi(r.PathValue("id"))
		sql = "UPDATE community.residents SET name=$1,sex=$2,age=$3,area=$4,living=$5,registered=$6::text::date,contact=$7,phone=$8 WHERE site=$9 AND id=$10 RETURNING id"
		args = append(args, id)
	}
	var id int
	if err := s.db.QueryRow(r.Context(), sql, args...).Scan(&id); err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"id": id})
}

func (s server) entry(w http.ResponseWriter, r *http.Request) {
	var e struct {
		Resident              int
		Kind, Title, Body, At string
		Visible               bool
	}
	if json.NewDecoder(r.Body).Decode(&e) != nil || strings.TrimSpace(e.Title) == "" || strings.TrimSpace(e.Body) == "" || !validDate("2006-01-02T15:04", e.At) {
		fail(w, 400, "请检查记录内容，记录时间不能晚于当前时间")
		return
	}
	args := []any{e.Resident, e.Kind, e.Title, e.Body, s.user.ID, e.At, e.Visible, s.user.Site}
	sql := "INSERT INTO community.entries(resident,kind,title,body,creator,author,at,visible) SELECT $1,$2,$3,$4,a.id,a.name,$6::text::timestamp,$7 FROM community.accounts a WHERE a.id=$5 AND EXISTS(SELECT FROM community.residents WHERE id=$1 AND site=$8)"
	if r.Method == "PUT" {
		id, _ := strconv.Atoi(r.PathValue("id"))
		sql = "UPDATE community.entries SET kind=$2,title=$3,body=$4,at=$6::text::timestamp,visible=$7 WHERE resident=$1 AND id=$5 AND EXISTS(SELECT FROM community.residents WHERE id=$1 AND site=$8)"
		args[4] = id

	}
	tag, err := s.db.Exec(r.Context(), sql, args...)
	if err != nil {
		dbError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(w, 404, "未找到对应的记录")
		return
	}
	send(w, map[string]int{"id": e.Resident})
}

func (s server) share(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(r.PathValue("id"))
	if r.Method == "DELETE" {
		tag, err := s.db.Exec(r.Context(), "UPDATE community.residents SET token=NULL WHERE id=$1 AND site=$2", id, s.user.Site)
		if err == nil && tag.RowsAffected() == 0 {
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
	var token string
	err := s.db.QueryRow(r.Context(), "UPDATE community.residents SET token=coalesce(token,$1) WHERE id=$2 AND site=$3 RETURNING token", rand.Text(), id, s.user.Site).Scan(&token)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]any{"url": s.origin + "/family#" + token, "localOnly": s.localOnly})
}

// The family view only reads the allowlisted fields for one active token.
func (s server) family(w http.ResponseWriter, r *http.Request) {
	var input struct{ Token string }
	var result json.RawMessage
	if json.NewDecoder(r.Body).Decode(&input) != nil {
		fail(w, 400, "请重新扫码")
		return
	}
	err := s.db.QueryRow(r.Context(), `
    SELECT json_build_object(
      'community',(SELECT name FROM community.sites WHERE id=p.site),
      'person',json_build_object('name',p.name,'age',p.age,'sex',p.sex,'avatar',p.avatar,
          'area',p.area,'living',p.living,'registered',p.registered,'contact',p.contact,'phone',p.phone),
      'entries',coalesce((SELECT json_agg(json_build_object('kind',kind,'title',title,'body',body,'author',author,
          'at',to_char(at,'YYYY-MM-DD"T"HH24:MI')) ORDER BY at DESC,id DESC)
        FROM community.entries WHERE resident=p.id AND visible),'[]'))
    FROM community.residents p WHERE token=$1`, input.Token).Scan(&result)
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
