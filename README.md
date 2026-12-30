# Sign Language Studio · 手语学习平台

用中文或英语学习美式手语（ASL）。先看 3D 示范，再跟练并分别评价自己能否看懂、能否独立打出手势。两种能力分别安排复习时间。

- **学习与复习**　3 个主题、15 个概念、30 道选择题，支持访客试练、双向复习、近七天统计和本机练习卡组的导入导出。
- **词典与翻译**　查询词汇、播放动作序列，导出上方为模型、下方为逐词高亮字幕的手语视频。未收录的英语单词可按字母拼写。
- **跟练与陪练**　浏览器在本地处理摄像头画面。可按薄弱词选择练习，查看工具执行状态、取消和恢复对话。联网前需确认发送内容。
- **挑战与互动**　提供限时挑战、马拉松、24 小时双人挑战、排行榜、社区举报审核和积分商城。摄像头对战显示练习结果。

## 本地启动

Windows 需要 Node.js 22.13+、pnpm、uv 和 MySQL 8.0。首次运行时设置环境变量 `HAND_MYSQL_HOME` 指向 MySQL 安装目录，或将 bin 目录添加到 PATH。已初始化的实例会读取项目内的本机配置。

在项目根目录执行

```powershell
npm run start
```

脚本准备 Python 3.12 环境、检查 MySQL、初始化学习数据，按需构建前端。打开 [本地网站](http://127.0.0.1:8727/) 注册账号，密码至少 8 个字符。页面和 API 共用一个端口。

- `npm run start -- -SetupOnly` 只准备运行环境。
- `npm run start -- -Port 8827` 更改网站端口。
- `.\scripts\build-hand.ps1` 在临时目录安装锁定依赖、执行前端测试并构建网站。

## 数据与备份

MySQL 只监听 `127.0.0.1:33727`。应用库为 `hand_studio`。数据库文件、头像和本机凭据分别保存在 `data/mysql`、`data/avatars` 和 `.env.hand`。请保留这些文件，避免将其提交到仓库。

在 `backend` 目录执行 `& $py -m hand.backup --verify` 可创建加密逻辑备份，并恢复到独立的校验库。下方测试命令给出了 `$py` 路径。备份保存在 `backups`，密钥为 `data/hand-backup.key`。请分开保管备份和密钥，头像目录需另行备份。

## 运维与验收

[运行与发布](deploy/README.md) 说明如何启用消息队列、设置审核人、检查监控和准备 HTTPS。首次使用时，队列服务可通过 `.\scripts\start-hand-queue.ps1` 启用。Redis、RabbitMQ 和 Celery 用于缓存与异步统计。应用运行期间自动检查加密备份。

[回归记录](docs/重构规划/04_回归记录.md) 列出各功能组的检查范围、性能结果和待测项目。

## 测试

完成环境初始化后，从根目录运行以下命令。测试使用独立的 `hand_studio_test` 库和本机端口 18727。

```powershell
$py = "$env:LOCALAPPDATA\HandStudio2027\python\Scripts\python.exe"
uv pip install --python $py pytest playwright
& $py -m playwright install chromium
Set-Location backend
& $py -m hand.test_support
& $py -m pytest -q hand
# 设置 $env:HAND_CHECK_VIDEO = '1' 可加入视频导出与解码检查
& $py -m hand.browser_check
& $py -m hand.load_check
```

### 每分钟回归

完成上面的测试库初始化后，在根目录运行 `.\scripts\quality-loop.ps1`。使用 `.\scripts\quality-loop.ps1 -Stop` 可在本轮结束后停止。若另有定时任务负责启动，请一并暂停该任务。

每轮在本机检查 Git 已跟踪文件和暂存区中的常见敏感标记，在测试库复用合成账号，检查登录、复习、课程、手机菜单、浏览器页面、摄像头拒绝授权和模拟陪练。浏览器使用端口 18729，18730 防止重复运行。每 60 秒检查一次 Git 和本机 8727 端口的只读就绪接口，若浏览器仍在执行，继续跟踪同一轮浏览器结果。完整注册与视频下载解码由上方单次命令单独执行。

结果在本机 `%LOCALAPPDATA%\HandStudio2027\quality` 下。`latest.json` 给出最近状态，`cycle-*.json` 最多保留 60 轮，`loop` 和 `full` 分别保存循环与单次测试截图，按页面覆盖。检查命中时仅记录文件名。发布前还需单独核对新增文件、Git 历史、许可及构建产物。

## 项目导航

[项目策划](项目策划.md) · [29 组功能验收](需求文档.md) · [技术架构](docs/重构规划/01_技术架构.md) · [功能规划](docs/重构规划/02_功能需求.md) · [交付计划](docs/重构规划/03_非功能需求与交付.md)

[后端](backend/hand) · [学习界面](frontend/web/src/views/module_hand) · [内置学习数据](backend/hand/catalog.json) · [前端测试](frontend/web/test-hand) · [模型许可](frontend/web/public/models/ATTRIBUTION.md)
