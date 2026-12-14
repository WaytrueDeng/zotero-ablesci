# Zotero AbleSci

Zotero 10 插件：从文献条目读取 DOI，向 AbleSci 发布文献求助并跟踪应助，获取 PDF 后添加到原条目。

> 本项目是社区插件，与 AbleSci 无隶属关系。它通过 AbleSci 网站当前使用的内部页面和请求实现功能；网站调整后，插件可能需要更新。请遵守 AbleSci 的服务条款和适用法律，仅使用自己有权访问的账号与文件。

## 下载与安装

从 [GitHub Releases](../../releases) 下载最新的 `zotero-ablesci-VERSION.xpi`，然后在 Zotero 中通过 **工具 → 插件 → 齿轮菜单 → 从文件安装插件…** 安装。需要 Zotero 10。

安装后，在 Zotero 设置的 **AbleSci** 页面扫码登录。选中一条带 DOI 的文献，右击并选择 **AbleSci：文献求助…**。提取、信息确认、发布、等待和下载进度都显示在 Zotero 原生窗口中。

## 工作流程

- 插件从选中的 Zotero 条目读取 DOI，并在发布前显示网站提取的元数据供用户确认。
- 用户确认后，插件检查网站返回的求助条件并发布。发布结果不确定时先查询结果，避免自动重复发布。
- 发布后每 10 秒检查应助状态。任务保存在 Zotero 数据目录，关闭任务窗口不会停止后台检查。
- 上传出现后，插件重新读取积分：积分不少于 500 时提示并自动使用免费高速通道；积分不足 500 时由用户选择普通或高速通道。高速通道收费规则以 AbleSci 当前页面为准；插件不自动采纳应助。
- 下载文件通过 PDF 文件头与长度校验后，作为本地附件添加到发起求助的 Zotero 条目。

## 隐私与数据

- 插件不要求或保存 AbleSci 密码。扫码登录的 Cookie 由 Zotero 保存在插件独立的 Cookie 环境中。
- 其他全文渠道可选择记住账号；可复用的登录值存入 Zotero 密码管理器，可在插件设置中清除。
- 本地任务记录保存在 Zotero 数据目录 `zotero-ablesci/tasks.json`，包含 DOI、文献元数据、任务状态和 Zotero 条目关联信息。
- CSRF 值和临时下载令牌只在请求期间使用，不写入任务记录。下载中转文件在导入后清理。
- 插件会向 AbleSci 网站发起登录、元数据查询、求助发布、状态查询和文件下载请求。不会上传 Zotero 文库或其他条目。
- 其他全文渠道读取选中条目的 DOI，并向相关服务发起必要请求；下载的 PDF 添加到该条目。

## 开发

需要 Python 3 和 Node.js；构建及测试不依赖第三方包。

```sh
node scripts/test-tasks.cjs
python3 scripts/build.py --github-repo OWNER/REPOSITORY
```

构建命令会在 `dist/` 生成可安装 XPI 和 `updates.json`。将 XPI 作为 GitHub Release 附件，并把生成的 `updates.json` 提交到仓库默认分支，插件才能检查后续版本。首次发布后不要随意更改插件 ID，否则 Zotero 会把它视作另一个插件。

主要代码位于 `addon/`，交互说明见 [`docs/ablesci-interaction.md`](docs/ablesci-interaction.md)。

## 兼容性与已知限制

- 目前针对 Zotero 10 开发；已在 Zotero 10.0.8 / Linux 完成真实端到端验证。
- AbleSci 尚无本项目可依赖的公开 API 契约；网页结构、请求字段、下载节点和积分策略都可能变化。
- 积分不足 500 的付费高速路径有自动化策略覆盖，但未用低积分账号实际扣费验证。
- 其他全文渠道可能因服务、验证方式或订阅范围变化而失效；部分流程尚需在 Zotero 中实测。
- 本项目尚未声明开源许可证。仓库公开不等于授予复制、修改或再发布代码的许可；维护者应在公开前选择许可证。

## 参与开发

欢迎通过 GitHub Issues 报告问题或提交改进。报告时请提供 Zotero 版本、操作步骤和脱敏后的错误信息；不要上传 Cookie、账号信息、CSRF 值、临时下载令牌或私人文献数据。
