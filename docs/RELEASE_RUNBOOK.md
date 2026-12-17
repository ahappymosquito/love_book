# Love Book 发布操作清单

从项目根目录用 PowerShell 执行。推送分支、发布标签和更新生产分别以当次授权为准。下列命令按阶段执行，任一步返回非零先定位原因。版本规则见[版本管理](VERSIONING.md)，服务器结构见[部署说明](DEPLOYMENT.md)。

## 1. 确认起点

```powershell
git status --short --branch
git log --oneline origin/master..HEAD
git diff --name-status origin/master..HEAD
gh repo view --json nameWithOwner,viewerPermission,defaultBranchRef
gh release view --json tagName,url
python scripts/deploy_host.py list
python scripts/deploy_host.py check --host cn-ts3
python scripts/deploy_host.py status --host cn-ts3
python scripts/deploy_host.py check --host cn
```

记录更新前的版本、完整 SHA 和两套镜像。远端分支有新提交时先核对差异。保留用户未提交的改动，按文件暂存。Windows 沙箱访问 GitHub 失败时先核对 `Get-Command gh.exe` 与 `whoami`，在用户上下文检查仓库权限，避免打印凭据。

## 2. 锁定候选版本

只改一次根目录 `VERSION`，在 `CHANGELOG.md` 补齐日期、用户可见变化和数据兼容性。用隔离的 SQLite 运行测试，避免开发机的线上数据库配置触发启动迁移。在独立的干净候选目录运行 `npm ci`，避免覆盖验收服务的依赖和 `.next`。

```powershell
$version = (Get-Content VERSION -Raw).Trim()
$tag = "v$version"
git ls-remote origin refs/heads/master "refs/tags/$tag"
python scripts/version.py sync
python scripts/version.py check --tag $tag
python scripts/deploy_host.py package --tag $tag
python scripts/deploy_host.py update --host cn --dry-run
poetry check --lock
cmd /c "set DATABASE_URL=sqlite://&& set PYTHON_DOTENV_DISABLED=1&& poetry run python -m pytest -q --basetemp=.pytest-tmp-release-$version"
cmd /c "cd web && npm ci --no-audit --no-fund && npm test && npm run build"
```

数据库和媒体有变化时，单独核对备份与兼容方案。已有同名标签时核对目标 SHA，禁止覆盖。手账交互回归方法见[前端说明](../web/README.md#手账分页回归)。HTTP 200 只能证明页面可达，登录后内容、触摸与滚轮仍需验证。

## 3. 提交、推送与构建

审查 `git diff --cached --check` 和 `git diff --cached --stat`，确认提交只包含目标文件。以下命令针对已确认的 `master` 发布提交。

```powershell
$sha = git rev-parse HEAD
git tag -a $tag -m "Love Book $version" $sha
git push --atomic origin HEAD:refs/heads/master "refs/tags/$tag"
git ls-remote origin refs/heads/master "refs/tags/$tag^{}"
gh run list --commit $sha --json databaseId,workflowName,headBranch,status,conclusion,url
```

核对远程分支和解引用后的标签都指向 `$sha`。分别跟踪该提交的 `ci` 和该标签的 `release-images`，例如 `gh run view <运行编号> --json headBranch,headSha,status,conclusion,jobs`。后者必须对应 `$tag`，同提交的 `master` 镜像演练只检查构建、冒烟和归档恢复。确认两套镜像的 publish 任务均成功，记录任务汇总里的摘要，并用 `gh release view $tag --json tagName,url,isDraft,isPrerelease` 核对正式发布。仅有分支 CI 或演练成功时不能部署新镜像。

本机无 Docker 引擎时，由 Actions 在推送镜像前运行候选容器。遇到网络等暂态故障，先查看失败步骤，确认提交和版本不变后可用 `gh run rerun <运行编号> --failed`。若需要改代码，走新版本，禁止移动已发布标签。

## 4. 固定版本更新并验收

重新核对 `HEAD`、`VERSION` 和线上基线，防止构建期间有其他发布。先预演，确认输出为 `LOVE_BOOK_IMAGE_TAG='X.Y.Z'`。生产更新器在版本变化时创建 `pre-release` 恢复点，随后更新两套容器。

```powershell
python scripts/deploy_host.py status --host cn-ts3
python scripts/deploy_host.py update --host cn --dry-run
python scripts/deploy_host.py update --host cn --yes
python scripts/deploy_host.py status --host cn-ts3
$health = Invoke-RestMethod 'https://tingle272.xyz/api/health' -TimeoutSec 15
if ($health.status -ne 'ok' -or $health.version -ne $version -or $health.git_sha -ne $sha) {
    throw '公网健康响应与发布提交不一致'
}
foreach ($path in '/', '/timeline') {
    $code = curl.exe -sS --max-time 15 -o NUL -w '%{http_code}' "https://tingle272.xyz$path"
    if ($code -ne '200') { throw "$path HTTP $code" }
}
```

两容器均需显示 `healthy` 且使用相同的固定版本。必要时用 `deploy_host.py run --host cn-ts3` 配合 `docker inspect --format` 只取镜像引用、版本、提交和摘要，不打印完整容器配置。健康检查刚启动时按间隔重查，勿重复执行更新。Nginx 路由未改时无需重启宿主机代理。

## 5. 留档和异常处理

在原始项目的 `release/love-book-X.Y.Z/` 保留 `RELEASE_NOTES.md`、`release-manifest.json`、校验和及发布记录。记录前后版本、完整 SHA、GitHub Release 和工作流链接、前后端镜像引用与摘要、备份结果、验证时间和 HTTP 状态。不要归档真实配置、登录链接、私钥或生产数据。

失败时先确认服务器实际运行的版本和恢复点，保留排查证据。若只是应用回退且数据库兼容，在获得回退授权后从上一个稳定标签对应的干净源码目录预演并恢复同一版本的前后端，再核对旧版本与旧 SHA。旧版无法读取新数据时，按[备份与恢复](BACKUP_RESTORE.md)先在临时库与临时卷演练。不得执行 `docker compose down -v`。
