package httpapi

import (
	"context"
	"net"
	"net/http"
	"strings"
	"time"

	"anyi/internal/config"
	"anyi/internal/identity"
	"anyi/internal/postgres"
	"anyi/internal/video"
)

type server struct {
	media               video.Provider
	user                identity.Actor
	db                  postgres.DB
	origin, staffOrigin string
	localOnly           bool
}

func New(db postgres.DB, c config.Config, providers ...video.Provider) http.Handler {
	var media video.Provider
	if len(providers) > 0 {
		media = providers[0]
	}
	return server{db: db, media: media, origin: c.FamilyOrigin, staffOrigin: c.StaffOrigin, localOnly: c.LocalOnly}.routes()
}

func (s server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/videos", s.protect("plan", "", server.videos))
	mux.HandleFunc("POST /api/videos", s.protect("plan", "上传长者视频", server.createVideo))
	mux.HandleFunc("POST /api/videos/{id}/complete", s.protect("plan", "提交视频上传", server.videoChange))
	mux.HandleFunc("POST /api/videos/{id}/retry", s.protect("plan", "重试视频处理", server.videoChange))
	mux.HandleFunc("PUT /api/videos/{id}/visibility", s.protect("plan", "调整视频开放范围", server.videoChange))
	mux.HandleFunc("DELETE /api/videos/{id}", s.protect("plan", "删除长者视频", server.videoChange))
	mux.HandleFunc("POST /api/videos/{id}/playback", s.protect("plan", "", server.videoPlayback))
	mux.HandleFunc("GET /livez", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		var ok int
		if err := s.db.QueryRow(ctx, "SELECT 1 FROM community.sites LIMIT 1").Scan(&ok); err != nil {
			w.WriteHeader(503)
			return
		}
		w.WriteHeader(204)
	})
	mux.HandleFunc("GET /api/safety", s.protect("plan", "", server.safety))
	mux.HandleFunc("POST /api/safety", s.protect("plan", "平安守护", server.safety))
	mux.HandleFunc("GET /api/plan", s.protect("plan", "", server.board))
	mux.HandleFunc("POST /api/plan", s.protect("plan", "照护安排", server.changePlan))
	mux.HandleFunc("POST /api/available", s.protect("plan", "", server.available))
	mux.HandleFunc("POST /api/devices", s.protect("staff", "设备授权", server.devices))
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
	mux.HandleFunc("GET /api/dashboard", s.protect("staff", "", server.dashboard))
	mux.HandleFunc("GET /api/people/{id}/measurements", s.protect("staff", "", server.measurements))
	mux.HandleFunc("POST /api/measurements", s.protect("staff", "新增健康监测", server.measurements))
	mux.HandleFunc("PUT /api/measurements/{id}", s.protect("staff", "修改健康监测", server.measurements))
	mux.HandleFunc("GET /api/data", s.protect("staff", "", server.data))
	mux.HandleFunc("GET /api/people/template", s.protect("staff", "", server.peopleTemplate))
	mux.HandleFunc("POST /api/people/preview", s.protect("staff", "", server.previewPeople))
	mux.HandleFunc("POST /api/people/import", s.protect("staff", "批量导入长者档案", server.importPeople))
	mux.HandleFunc("POST /api/people", s.protect("staff", "新建档案", server.person))
	mux.HandleFunc("PUT /api/people/{id}", s.protect("staff", "修改档案", server.person))
	mux.HandleFunc("POST /api/entries", s.protect("staff", "新增服务记录", server.entry))
	mux.HandleFunc("PUT /api/entries/{id}", s.protect("staff", "修改服务记录", server.entry))
	mux.HandleFunc("GET /api/share/{id}", s.protect("staff", "查看家属码", server.share))
	mux.HandleFunc("POST /api/share/{id}", s.protect("staff", "查看家属码", server.share))
	mux.HandleFunc("DELETE /api/share/{id}", s.protect("staff", "停用家属码", server.share))
	mux.HandleFunc("POST /api/family", s.family)
	mux.HandleFunc("GET /family", func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, "dist/index.html") })
	mux.Handle("GET /", http.FileServer(http.Dir("dist")))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mediaSource := ""
		if s.media != nil {
			mediaSource = " https://" + s.media.Host()
		}
		playbackSources := mediaSource
		if h, ok := s.media.(interface{ CDNHost() string }); ok && h.CDNHost() != "" {
			playbackSources += " https://" + h.CDNHost()
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:"+mediaSource+"; media-src 'self' blob:"+playbackSources+"; connect-src 'self' "+mediaSource+" https://*.myqcloud.com https://*.qcloud.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.Contains(r.URL.EscapedPath(), "%") {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			if r.URL.Path != "/api/family" && !isStaff(r, s.staffOrigin) {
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

func isStaff(r *http.Request, base string) bool {
	peer, _, _ := net.SplitHostPort(r.RemoteAddr)
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	origin := r.Header.Get("Origin")
	if base != "" {
		return strings.HasPrefix(base, "https://") && base == "https://"+r.Host && (origin == "" || origin == base) && r.Header.Get("Sec-Fetch-Site") != "cross-site"
	}
	return net.ParseIP(peer).IsLoopback() && (host == "localhost" || host == "127.0.0.1" || host == "::1") &&
		(origin == "" || origin == "http://"+r.Host) && r.Header.Get("Sec-Fetch-Site") != "cross-site"
}
