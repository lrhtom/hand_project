# 手语网站运行与发布

## Windows 单机

执行 `npm run start`。程序使用项目内 MySQL 和本机单个 API 进程，监听 127.0.0.1。可以设置 `HAND_MYSQL_HOME` 指向包含 bin 的安装目录。测试使用单独的数据库、消息队列和端口。

网站默认按半小时检查一次最近一次数据库备份，超过 23 小时就创建加密备份。设 `HAND_AUTOBACKUP=0` 可关闭。仅在服务运行期间生效。备份不含头像，需另存 `data/avatars`，并将备份与解密密钥分开保管。校验命令会保留独立的恢复库，定期检查占用。

## 统计服务

先用 `npm run start -- -SetupOnly` 初始化数据库。安装并启动 Docker 后，在项目根目录执行

```powershell
.\scripts\start-hand-queue.ps1
```

脚本启动 Redis、RabbitMQ、本机 Celery 消费进程和转发进程。在 `data` 生成队列密钥和启用标记，后续启动网站自动检查队列。端口 33728、33729 仅绑定到回环地址。开发模式使用临时存储。缓存内容和代理消息可以丢弃，任务原始记录保存在 MySQL。查看服务状态可使用 `docker compose -f deploy/compose.yaml ps`，配置验证时需要先在进程内加载本机队列密钥。

在支持项目路径挂载的 Windows 主机，首次启用时可执行 `.\scripts\start-hand-queue.ps1 -Persistent`。持久化配置将数据写入 `data/redis` 和 `data/rabbitmq`，Redis 仅保存可重新加载的词条和心跳。不要在有在途任务时切换存储配置。消息队列使用独立虚拟主机 studio。

课程完成及正式复习在同一事务写入业务记录和 study_outbox。生产者无法连接时按 5、30、120 秒延期，已投递但未处理的事件保留 180 秒租约。最多尝试 4 次。消费者锁定事件，在同一事务内更新统计并标记完成。业务请求不等待统计。首次启用只统计已有待发事件。

- `data/worker.log` 和 `data/relay.log` 记录消费、转发和异常。转发进程每 20 秒检查失败事件和超过 60 秒的积压，异常写入本地日志。
- 以有权账号访问 `GET /api/v1/ops` 查看待处理数、最长等待秒数、失败数、备份年龄和转发心跳。心跳超时需要检查转发进程与 Redis。
- 在 backend 目录，用项目 Python 执行 `-m hand.operations --status` 查询数据库中的状态。修复原因后执行 `-m hand.operations --retry 事件编号` 仅重排失败事件。不会直接增加奖励。
- 压测和演练应使用测试库。先按根目录说明初始化测试库，在新的 PowerShell 窗口运行下列命令。演练等待 5 分钟，让 100 个测试账号完成课程后再转发，期间不要另开测试库转发进程。

```powershell
$env:HAND_TEST_DATABASE = '1'
$env:HAND_QUEUE_SECRET = [IO.File]::ReadAllText((Resolve-Path data/queue.key).Path).Trim()
$py = "$env:LOCALAPPDATA\HandStudio2027\python\Scripts\python.exe"
Set-Location backend
& $py -m hand.queue_check
& $py -m hand.load_check
```

## 社区与陪练

将审核人的账号 ID 用英文逗号分隔后设置为服务环境变量 `HAND_MODERATORS`。账号 ID 从个人主页核对。空配置不会授予权限。审核人可在社区页面处理其他用户的留言举报、恢复展示。操作留有审计记录。

陪练默认离线。联网时用户确认将发送的对话和练习词。每轮使用账号和运行 ID 隔离，事件在应用进程内保留 30 分钟。刷新时仅查询原任务，取消会停止后续调用。已经发送的文字无法撤回。应用重启或切换进程会丢失恢复状态，此版本应使用一个 API 进程。

## HTTPS 发布准备

1. 在单独主机准备运行环境、数据库、备份与恢复验证。不要把本机数据目录、凭据或密钥放进发布包。
2. 为网站和 Caddy 进程设置相同的 `HAND_PUBLIC_HOST`，值只含域名。网站据此限制 Host，并为会话 Cookie 启用 Secure。公开访问通过 HTTPS，后端仍绑定本机。
3. 先运行 `caddy validate --config deploy/Caddyfile --adapter caddyfile`。完成域名解析、证书签发与防火墙检查后，再由运维服务托管反向代理和应用进程。
4. 从外部检查 `/api/health` 和 `/api/ready`，再测注册、复习、视频导出与退出。出现异常时暂停写入，保存增量和日志，核对数据库兼容性后切回已验证版本。

此处提供单机发布配置。公开域名、证书、生产环境监控通知渠道和异机恢复需要在目标环境确认。
