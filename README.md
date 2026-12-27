# idea-landscape

在写代码或购买软件之前，先查现有产品能解决哪一步、还缺什么。向 AI 提一个具体问题，就能得到一份便于决策的摘要和一份列有来源、费用与使用条件的研究报告。

[English](README_EN.md) · [四个调研案例](examples/README.md) · [自动测试](https://github.com/a47968207-hash/idea-landscape/actions/workflows/tests.yml)

## iPhone 录音怎样自动变成 Obsidian 笔记？

这次从一份[随身录音设备调研](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-pm-brief.md)继续调查。一个影响选择的问题是，你准备在 Obsidian 里新录音，还是想继续使用苹果的语音备忘录？

[阅读速读版](examples/04-iphone-obsidian/pm-brief.md) · [查看完整研究](examples/04-iphone-obsidian/full-research.md) · [独立复核改变了哪些建议](examples/04-iphone-obsidian/review.md)

![新案例速读版的实际页面](assets/report-preview.png)

## 安装并开始调研

需要 Python 3、Git，以及可以联网搜索并支持 Agent Skills 的工具。下面以 Codex 为例。

```bash
git clone https://github.com/a47968207-hash/idea-landscape.git
cd idea-landscape
bash install.sh --target codex
```

也可将 `codex` 换成 `claude`、`cursor`、`antigravity` 或 `opencode`。新开会话，输入下面的问题。

> 使用 idea-landscape 帮我调研。每天有很多工作群消息，我想只看与我有关的决定和待办。哪些现有功能能直接用？哪些需要管理员开通？

选择单模型调研即可开始：助手会先输出对本次核心目的与边界的理解供你确认，确认后再开始检索。需要独立复核时，选择双模型调研，第二个模型也会先输出对核心目的与评审框架的理解，经主模型核验无误后再执行独立检索与初稿核对。两种方式都会生成 Markdown 摘要和完整报告，还可以生成相互链接的 HTML 页面。

## 复用旧报告，继续追问

把旧报告或项目文档的路径告诉助手。它会查看相关章节，检查旧结论的适用条件，再补查影响选择的新信息。也可以在本机先找相关章节。

```bash
python3 scripts/find_reports.py --root examples iPhone Obsidian 语音备忘录
```

`--root` 可重复使用，接受 Markdown 文件或目录。命令按每节匹配到的不同关键词数排序，只输出路径、标题、行号和匹配数量。它不联网。发给外部模型或搜索服务之前，请先检查资料中是否含有私人信息。

**第一次提问**  我已经做过随身录音设备调研。参照这份报告，查一下 iPhone 录音自动转成 Obsidian 笔记有哪些方案。

**接着问**  如果已有 200 条中文录音，只想在 Mac 本地转写，怎样先用三条测试？重复导入会不会覆盖批注？

[voice-memory](https://github.com/a47968207-hash/voice-memory) 提供合成语音演示和三条录音的试用步骤。两个项目由同一作者维护，报告也列出了手机自带功能和其他工具。

## 时间、费用和数据

- 在[工作群消息案例](examples/01-idea-im-efficiency/pm-brief.md)中，初稿约用 15.8 分钟，独立检索与复核约用 14 分钟，核对来源和整理报告约用 7.5 分钟，总计约 37.3 分钟。新问题的耗时会随检索范围和模型变化。
- 默认由当前 AI 工具执行研究。独立复核会额外使用本机登录的 Codex 额度。需要 Node.js、Codex CLI 和 `@openai/codex-sdk`。可使用 `npm install -g @openai/codex @openai/codex-sdk` 安装，再运行 `codex login`。每次调研由用户选择是否启用。
- 联网查询会将检索词发送给相关服务。独立复核还会使用研究问题、限制条件、初稿和选定资料。只提供允许使用的内容。网页和社区帖子用于查找线索，结论应核对原始文档或实际行为。
- `install.sh` 保留自定义文件。同名文件内容不同时，先在 `${XDG_STATE_HOME:-~/.local/state}/idea-landscape/backups/` 保存旧版本，终端会显示具体路径。第三方安装器的更新行为由各自工具决定。

## 开发与检查

```bash
python3 scripts/doctor.py
python3 -m unittest discover -s tests -v
python3 scripts/render_html_report.py --pair examples/04-iphone-obsidian/pm-brief.md examples/04-iphone-obsidian/full-research.md --review examples/04-iphone-obsidian/review.md --out-dir output
```

[SKILL.md](SKILL.md) 说明调研步骤。[scripts](scripts/) 包含仓库检索、网页读取、报告渲染与独立复核工具。[references](references/) 包含报告模板。感谢 [last30days-skill](https://github.com/mvanhorn/last30days-skill) 提供的多渠道检索思路。

[MIT 许可](LICENSE)
