# Love Book 版本与发布

`VERSION` 是 Love Book 前端、后端和容器镜像的唯一应用版本来源。`package-lock.json` 与 `poetry.lock` 中其余版本均为依赖版本。

## SemVer 规则

- patch（`0.3.0 -> 0.3.1`）：兼容的缺陷修复。
- minor（`0.3.1 -> 0.4.0`）：兼容的新功能。
- major（`1.4.0 -> 2.0.0`）：需要调用方或部署方配合的破坏性升级。
- 普通开发提交不修改 `VERSION`；没有对应 Git 标签的提交均为未发布代码。

## 日常开发

1. 从最新 `master` 创建功能分支。
2. 在 `CHANGELOG.md` 的 `Unreleased` 下记录用户可见改动、修复和数据库变化。
3. 运行 `python scripts/version.py check`、后端测试和前端构建。
4. 合并代码，但不为每个提交递增应用版本。

普通分支 push 和 pull request 由 `ci.yml` 并行执行后端版本检查与测试、前端测试与生产构建。同一分支或 PR 的新运行会取消过期检查。Poetry 下载包、npm 和 Next.js 编译缓存用于提速，每次仍按锁文件安装。

当 `master` 更新镜像工作流、Dockerfile、Docker 忽略文件、冒烟脚本或镜像加载动作时，`release-images` 额外执行只读演练。它在独立任务中重新加载两个镜像并再次冒烟，不登录 GHCR。演练成功不能作为正式发布凭据。完整操作见[发布操作清单](RELEASE_RUNBOOK.md)。

## 准备发布

以下以 `0.15.0` 为例。先编辑根目录 `VERSION`，将 `CHANGELOG.md` 中待发布内容放到带日期的版本标题下。

```powershell
python scripts/version.py sync
python scripts/version.py check --tag v0.15.0

# 2. 使用锁文件验证
poetry sync --no-root
poetry run python -m pytest -q --basetemp=.pytest-tmp-release-local
cmd /c "cd web && npm ci --no-audit --no-fund && npm test && npm run build"

# 3. 在生产更新前确认下方镜像冒烟成功
git add VERSION CHANGELOG.md web/package.json web/package-lock.json
git commit -m "chore: release 0.15.0"
git tag -a v0.15.0 -m "Love Book 0.15.0"
```

只有明确推送 `vX.Y.Z` 标签才会触发 GHCR 镜像发布。`release-images` 同时执行以下两组任务。

1. `verify` 复用 `ci.yml` 的前后端测试。前端生产构建由镜像内的 `npm run build` 完成。
2. `prep` 校验标签、版本和发布说明。`smoke` 各构建一次前后端镜像，核对 OCI 版本标签并运行 `scripts/ci_smoke_image.sh`。后端使用隔离 SQLite，`/health` 的状态、版本和提交必须匹配。前端首页与 `/timeline` 必须返回 200。

两组都成功后，`publish` 加载冒烟过的镜像归档，核对镜像 ID 后推送 `X.Y.Z` 与 `sha-xxxxxxx` 标签。摘要见任务汇总。随后移动 `latest` 并创建 GitHub Release。手动修复和自动更新 `latest` 共用并发组。镜像归档仅在本次运行内交接，保留两天。

Git 标签带 `v`（`v0.15.0`），镜像标签不带（`0.15.0`）。生产固定版本，普通 `master` push 不会移动 `latest`。

## 智能体打包到生产

镜像发布成功后，用命名 SSH 主机把稳定版送到生产，不要手写 IP 或把私钥放进仓库。智能体只读 `LOVE_BOOK_SSH_HOSTS`（`~/.ssh/config` 的 Host 名）；CLI 是 `python scripts/deploy_host.py`。第一项做检查，`User=root` 的项跑更新器。完整说明见 [`DEPLOYMENT.md`](DEPLOYMENT.md)。

```powershell
python scripts/deploy_host.py package --tag v0.15.0
python scripts/deploy_host.py check --host cn-ts3
python scripts/deploy_host.py status --host cn-ts3
python scripts/deploy_host.py update --host cn --dry-run
python scripts/deploy_host.py update --host cn --yes
```

`update --yes` 会 SSH 到具备更新能力的主机，执行 `LOVE_BOOK_IMAGE_TAG='0.15.0' bash /home/ts3/love-book/update.sh`，标签取自本地 `VERSION`。更新器确认两套镜像的 OCI 版本标签完全一致，仅在发现新版本时创建 `pre-release` 恢复点，然后启动并验证 `/api/health` 和首页。`deploy_host.py` 随后轮询 `/api/health`，`version` 与 `VERSION` 不一致就以失败退出。未经当次明确授权不得加 `--yes`。

服务器上的 `update.sh` 不在仓库里。它只接受 `LOVE_BOOK_IMAGE_TAG` 并拉取对应的 `X.Y.Z` 镜像，说明见 [`DEPLOYMENT.md`](DEPLOYMENT.md) 的“服务器 `update.sh` 按固定标签拉取”。

## 生产部署与验证

生产 Compose 工作目录独立于 Git 仓库，更新器和备份程序已经安装在服务器上，不随本仓库分发。`/api/health` 返回应用版本和完整 Git SHA。

```bash
curl -fsS https://tingle272.xyz/api/health
```

生产前后端必须固定为同一个 `X.Y.Z` 镜像标签；需要更强的供应链固定时，前后端同时指定同一次发布生成的镜像 digest。不得使用 `latest`。

## 发布前备份

每次包含数据库变化的发布都要先备份数据库和 `love_book_media`。生产使用 [`BACKUP_RESTORE.md`](BACKUP_RESTORE.md) 中的已校验恢复点格式，备份文件放在服务器受保护目录，不提交仓库。确认恢复点包含 `SUCCESS` 后再部署。当前启动迁移只允许向前兼容地增加或扩展结构，不在启动时删除业务表、旧媒体或旧字段。

## 显式兼容版本

日常更新不自动回滚。仅在明确需要兼容旧环境时，前后端才一起指定同一版本镜像。切换后必须验证 `/api/health`。只有旧应用确实无法读取新数据库时，才按 [`BACKUP_RESTORE.md`](BACKUP_RESTORE.md) 在临时数据库和临时 volume 演练成功后恢复生产。

## 依赖更新

- 后端只通过 `pyproject.toml` 声明直接依赖，提交 `poetry.lock`；Docker 与 CI 使用 `poetry sync`。
- 前端提交 `package.json` 与 `package-lock.json`；Docker 与 CI 使用 `npm ci`。
- 依赖升级单独提交，并运行完整测试与构建；不要在普通功能提交中顺手刷新整个锁文件。
