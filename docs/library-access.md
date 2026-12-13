# 301 图书馆 DOI 全文获取

插件通过图书馆代理 `lib.plagh.cn` 建立独立的 Zotero Cookie 环境。首次使用时询问图书馆账号密码；原始密码用于计算网站要求的 MD5 登录值，不写入插件首选项或任务文件。用户可勾选记住账号，将账号及可复用的 MD5 登录值保存在 Zotero 密码管理器中，以便会话过期时自动重新登录。插件设置中可清除保存的登录值。登录出现在线会话冲突时，按用户已授权的“继续访问”流程处理，可能使其他设备上的同账号会话下线。

选中一条带 DOI 的 Zotero 条目后，插件通过 DOI 前缀或 doi.org 返回的出版社域名选择路由，使用与登录相同的 Cookie 环境在后台浏览器中进入对应的图书馆数据库入口。专用路由包括 Nature、Cell、Science、ScienceDirect 和 Wiley；Cell 与 ScienceDirect 的 DOI 需先解析为 PII。其他路由包括 NEJM、NEJM Evidence、NEJM Catalyst、NEJM Journal Watch、JAMA、BMJ、AHA、Springer、LWW、ProQuest、Annual Reviews、Taylor & Francis、ACS、ASM、RSNA、ACP、IEEE、ACM、Karger、JNS、AJNR、Health Affairs、AJTMH 和 Cochrane，以及目录中列出的 OUP 三种期刊。OUP 路由只接受 Genetics、BioScience 和 AJHP，不代表其他 OUP 期刊有权限。LWW 的图书馆入口是 Ovid，需实际验证其登录跳转；图书馆目录说明全文目前限于 2023 年 12 月以前。

PHMC 是聚合数据库，出版商 DOI 不一定解析到 ProQuest，因此不能保证按 DOI 自动选择 PHMC。皇家医学会期刊、NSTL 回溯期刊等入口涉及易阅通或聚合站点，当前没有可验证的通用 DOI 到 PDF 转换方式，仍需在各站点内检索。

对于其他出版社，插件会尝试经 DOI 解析的文章页、文章中提供的 PDF 元数据或常见的 DOI PDF 地址。自动获取并非所有平台都已实测：部分出版社的页面需要 JavaScript、额外授权或验证码，个别站点的文章与 PDF 路径不符合通用规则。所有出版社地址须匹配允许的域名，然后改写到图书馆代理；根据文章元数据中的 PDF 地址下载前，页面 DOI 须与选中条目一致。下载响应必须是 PDF，才会作为本地附件添加到原条目。

如果出版社文章页返回 403 或人机验证页，插件在同一 Cookie 环境打开 Zotero 可见浏览器。用户完成网站验证并点击“验证完成，继续下载”后，插件重新检查文章页，再在后台下载。用户关闭窗口会取消本次任务。插件不自动解答验证码。

## 验证范围

2026-12-12 使用图书馆账号进行的手动请求验证：

- Wiley 示例 DOI `10.1002/anie.201912119`：代理文章页返回 DOI 和 PDF 元数据；`pdfdirect` 返回约 3.6 MB、以 `%PDF-` 开头的 PDF。该示例为开放获取文章，不能证明所有付费文章均有馆藏权限。
- Nature 示例 DOI `10.1038/s41586-021-03819-2`：代理文章页在延长等待后返回 `citation_pdf_url`；代理 PDF 地址返回约 3.65 MB、以 `%PDF-` 开头的 PDF。该示例为开放获取文章，不能证明所有付费文章均有馆藏权限。
- ScienceDirect 示例 DOI `10.1016/j.cell.2024.11.015`：doi.org 重定向给出 PII；代理文章页返回 403 人机验证。通过验证后的 PDF 权限尚未实测。
- Cell 示例 DOI `10.1016/j.cell.2024.05.048`：Cell Press 代理文章页返回匹配 DOI，PDF 返回 7,850,559 字节。Science 示例 `10.1126/science.aef7772` 返回 797,940 字节 PDF；另一个 Science 示例 `10.1126/science.adj6598` 的 PDF 请求跳转回文章页。测试未证明付费内容的订阅范围。
- 图书馆目录中的 37 个期刊入口页面已读取。NEJM、Science、AHA、Springer、Taylor & Francis、ACS、ASM、RSNA、ACP、ACM、JNS、Health Affairs 等代理首页有 200 响应；JAMA、BMJ、Annual Reviews、AJNR、Karger 和 OUP 首页遇到 403，IEEE 遇到 418，Cochrane 遇到 419。首页响应不等于文章或 PDF 权限。AHA 和 ACS 的样例 PDF 请求返回 HTML，JAMA 样例文章返回 403，均未验证到 PDF。

这些路由是网站和出版社当前实现，不是公共 API。插件内登录、可见验证窗口及导入附件仍需在 Zotero 10 中进行端到端检查。
