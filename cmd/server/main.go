package main

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"anyi/internal/config"
	"anyi/internal/httpapi"
	"anyi/internal/postgres"
	"anyi/internal/video"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("服务异常退出", "error", err)
		os.Exit(1)
	}
}

func run() error {
	c, err := config.Load()
	if err != nil {
		return err
	}
	mode := "local"
	if len(os.Args) > 1 {
		mode = os.Args[1]
		if len(os.Args) != 2 || (mode != "serve" && mode != "migrate") {
			return errors.New("用法: anyi [migrate|serve]")
		}
		if c.Demo {
			return errors.New("独立迁移和生产服务不允许 DEMO=1")
		}
	}
	if mode == "serve" {
		if err := c.ValidateProduction(); err != nil {
			return err
		}
	}
	if mode != "migrate" {
		if _, err := os.Stat("dist/index.html"); err != nil {
			return errors.New("缺少 dist/index.html，请先运行 npm run build")
		}
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := pgxpool.New(ctx, c.DatabaseURL)
	if err != nil {
		return errors.New("请检查 DATABASE_URL 格式")
	}
	defer db.Close()
	startup, cancel := context.WithTimeout(ctx, 2*time.Minute)
	if mode == "serve" {
		err = postgres.Verify(startup, db)
	} else {
		err = postgres.Initialize(startup, db, c.Demo, c.AdminPassword)
	}
	cancel()
	if err != nil {
		return err
	}
	if mode == "migrate" {
		slog.Info("数据库迁移完成")
		return nil
	}
	go httpapi.RunSafety(ctx, db)
	media, err := video.FromEnv()
	if err != nil {
		return err
	}
	go httpapi.RunVideos(ctx, db, media)
	srv := &http.Server{
		Addr:              c.Address,
		Handler:           httpapi.New(db, c, media),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      20 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	listener, err := net.Listen("tcp", srv.Addr)
	if err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(listener) }()
	slog.Info("安颐照护启动", "address", c.Address, "family", c.FamilyOrigin)
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdown); err != nil {
			srv.Close()
			return err
		}
		return nil
	}
}
