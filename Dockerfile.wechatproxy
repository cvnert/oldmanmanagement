FROM golang:1.26.3-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
COPY cmd/wechatproxy/ ./cmd/wechatproxy/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /wechatproxy ./cmd/wechatproxy

FROM alpine:3.23
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /wechatproxy /wechatproxy
ENV PORT=8080
EXPOSE 8080
ENTRYPOINT ["/wechatproxy"]
