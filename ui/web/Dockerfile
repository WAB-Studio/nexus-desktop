# Nexus web: its files, already built (`npm run build:web`) and compressed, behind nginx without root (docs/decisions.md).
FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim@sha256:a8cb0f33d51fa107c96fd2bd3a71aaf564ec131e9d2bdf8700944f0ed8b170d7
COPY ui/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY dist-web /usr/share/nginx/html
# The image's own start rewrites its configuration, and this one runs on a disk it can only read.
ENTRYPOINT ["nginx", "-g", "daemon off;"]
