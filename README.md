# idea-landscape

**有了一个产品想法，先看看别人已经做到了哪一步。** 说出你要解决的问题，idea-landscape 会比较软件自带功能、现成产品和开源项目，列出可以先试的方案、费用和权限要求，以及值得自己开发的部分。

我原本打算花两周写一个跨平台的群消息助手。开完会回来，面对几百条未读消息，我只想知道**还有谁在等我回复**。查完几款办公软件的内置功能和跨平台读取限制，我决定暂缓开发，先试试最常用的软件能不能把提及我的消息和待办事项列出来。[查看当时的调研](examples/01-idea-im-efficiency/pm-brief.md)

受 [last30days-skill](https://github.com/mvanhorn/last30days-skill) 从多个渠道查找资料的启发，我把这套调研方法做成了 Agent Skill。每次调研会生成一份便于做决定的摘要和一份列明费用、限制与来源的完整报告。

[English](README_EN.md) · [四个调研案例](examples/README.md)

![实际报告预览，比较 iPhone 新录音和已有语音备忘录写入 Obsidian 的几种办法](assets/report-preview.png)

iPhone 录音怎样自动变成 Obsidian 笔记？ [读摘要](examples/04-iphone-obsidian/pm-brief.md) · [查完整报告和来源](examples/04-iphone-obsidian/full-research.md)

## 安装并打开一份报告

需要 Git、Bash 和 Python 3。下面以 Codex 为例。最后一行用仓库自带的案例生成网页，不调用模型。

```bash
git clone https://github.com/a47968207-hash/idea-landscape.git && cd idea-landscape
bash install.sh --target codex
example=examples/04-iphone-obsidian
python3 scripts/render_html_report.py --pair "$example/pm-brief.md" "$example/full-research.md" --review "$example/review.md" --out-dir output
```

用浏览器打开 `output/pm-brief.html`，就能在摘要、完整报告和复核记录之间切换。使用其他工具时，可将 `codex` 换成 `claude`、`cursor`、`antigravity` 或 `opencode`。

**开始自己的调研。** 在支持联网搜索的工具里新开一个会话，可以像下面这样提问。

> 用 idea-landscape 帮我查一下。我每天要看十几个工作群，开会回来经常漏回消息。没有管理员权限，哪些自带功能能列出等我答复的事？已经点开却忘回的消息也能找到吗？

助手会先请你确认目的和限制，并选择是否需要第二个模型独立复核。选择单模型即可开始调研。

## 哪些发现改变了选择

| 最初的打算 | 查到的关键区别 | 下一步 |
| --- | --- | --- |
| [把飞书、钉钉、企业微信和 Slack 的群消息汇总到一起](examples/01-idea-im-efficiency/full-research.md) | 提及我的消息、未读消息和已读未回是三种情况。跨平台还要逐一确认读取权限，有些功能需要付费席位 | 暂缓两周的开发计划。先在一个常用软件里查看提及和待办，记录还会漏掉哪些回复 |
| [把 iPhone 录音自动写进 Obsidian](examples/04-iphone-obsidian/review.md) | 新录想法和导入已有语音备忘录需要不同的操作。复核时还发现，想回听原音需要提前检查保存选项 | 新录音先试内置功能。旧录音先拿三份副本，检查能否搜索、回听，重复导入后批注是否保留 |

工作群案例中，初稿约用 15.8 分钟，独立检索与复核约用 14 分钟，核对来源和整理报告约用 7.5 分钟，合计约 37.3 分钟。不同问题耗时会有差异。产品价格和权限也会变，采购前请用自己的账号核实。

## 日常提问速查

| 想做什么 | 可以这样问 |
| --- | --- |
| 找现成方案 | 我想把课程录音和课件整理成图文笔记。请比较自带功能、插件和开源项目，列出各自还要手动做的步骤。 |
| 比较采购和自研 | 我们有 20 人。请把一年订阅费、接入和维护工作分开算，查不到报价的地方列出要向供应商确认的问题。 |
| 复用旧报告 | 参考我提供的设备调研，检查哪些建议还适用，只补查会改变选择的更新。 |
| 设计一次小范围试用 | 已有 200 条中文录音，只能在 Mac 本地转写。怎样先试三条，确认重复导入不会覆盖批注？ |

录音案例沿用了[随身录音设备调研](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-pm-brief.md)。[Voice Memory](https://github.com/a47968207-hash/voice-memory) 提供合成语音演示和试用步骤。两个项目由同一作者维护，报告也比较了手机自带功能和其他工具。

调研结束、准备将技术方案、对外说明或代码改动定稿前，可以用 [gpt-review](https://github.com/a47968207-hash/gpt-review) 让独立模型按三分法核对事实，并在断网隔离环境中测试陌生读者单看文档能否读懂。本机同时安装两个技能时，`gpt-review` 会自动复用 `clean_fetch.py` 留存的 72 小时网页原文快照。

## 调研过程和工具

```mermaid
flowchart TD
    A["确认问题、限制和复核方式"] --> B["查找已有报告中的相关章节"]
    B --> B2["识别需求类型：新技术先探行业活词扩方向，日常事务先查自带功能与动作拆解"]
    B2 --> C["检索产品文档、开源仓库和使用反馈"]
    C --> D["比较功能、费用和权限，形成初稿"]
    D --> E["核对来源和适用条件"]
    A -.-> F["可选的 Codex 独立检索"]
    F --> G["对照初稿，检查遗漏和分歧"]
    D -.-> G
    G --> E
    E --> H["决策摘要和完整研究报告"]
```

| 工具 | 用途 |
| --- | --- |
| 当前 AI 工具与 [SKILL.md](SKILL.md) | 理解问题、检索资料、核对原始出处，生成两份 Markdown 文档 |
| `find_reports.py` | 离线检索本地 Markdown 文件，返回章节、行号和匹配的关键词数量 |
| `gh_scout.py`、`clean_fetch.py` | 查找 GitHub 项目、提取网页正文 |
| `verify_survey_sdk.mjs` | 选择独立复核后，让 Codex 先独立检索，再与初稿比较 |
| `render_html_report.py` | 把已有报告转成可以相互跳转的 HTML 页面 |

## 费用、数据和更新

- **独立复核可选。** 主模型会先检查 Codex 对问题和复核范围的理解。独立检索和复核会额外消耗 Codex 额度。请先安装 Node.js，运行 `npm install -g @openai/codex @openai/codex-sdk` 和 `codex login`。
- **注意资料范围。** 联网搜索会向相关服务发送检索词。独立复核还会使用问题、限制条件、初稿和选定资料。请先移除不宜发送给外部服务的内容。
- **再次安装。** `install.sh` 保留自定义文件。覆盖内容不同的同名文件前，旧版本会备份到 `${XDG_STATE_HOME:-~/.local/state}/idea-landscape/backups/`。第三方安装器的更新方式可能不同。

## 本地检查与开发

```bash
python3 scripts/doctor.py
python3 scripts/find_reports.py --root examples iPhone Obsidian --limit 2
python3 -m unittest discover -s tests -v
```

`--root` 可重复指定，接受 Markdown 文件或目录。查找旧报告的命令只在本地运行。

[调研步骤](SKILL.md) · [报告模板](references/) · [工具脚本](scripts/) · [自动测试](https://github.com/a47968207-hash/idea-landscape/actions/workflows/tests.yml) · [MIT 许可](LICENSE)
