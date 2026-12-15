# 把本班的材料变成课堂短题

教师指定年段、教材、科目、章节及希望考查的知识点。Agent 负责读材料、制题、核对和导入。软件读入的是整理后的题库文件。Word / PDF 取文仅是备课的第一步，单纯提取文字不会自动生成题目。

## 从 Word 或 PDF 开始

可以使用 Agent 已具备的本地取文工具，也可以使用随仓库提供的可选脚本。运行知识峡谷本身不需要 Python。脚本使用 Python 3，读取 `.docx` 只需标准库，读取文字版 PDF 另需 `pypdf`。缺少依赖时可在本机独立环境里安装。

```sh
python scripts/extract-material.py "local/第一章.docx"
python scripts/extract-material.py "local/知识清单.pdf"
```

结果写入 `local/extracted/`，Word 按段落、PDF 按页标注位置。遇到同名文件请先核对版本。旧式 `.doc` 先用本机 Word 或 WPS 另存为 `.docx`。扫描件要在本机识别再核对，尤其注意负号、上下标、公式、表格和选项换行。脚本不执行文档宏、不做 OCR，也不会自动理解图片。

若只需筛选高中内置题，读取 [content/questions](../content/questions) 的数组，依据知识点、题干和教师指定的已学范围筛选。复制到本机新文件，题号改为 `LOCAL-` 加原题号，保留出处和审核状态。不要仅靠“高一”“上册”等关键词筛选，内置题没有完整的教材章节标签。

## 制题和审核

- 同一题只考一个明确知识点。双人 PK 默认每题 12 秒，适合短题干、短选项和概念辨析。长材料或较难的题建议拆分，或在全班接力选择不限时。
- 每题有唯一正确答案，解析说明依据。数学、物理写明条件和单位。不可依赖图片位置、LaTeX 排版、固定选项顺序或“以上皆是”。单选题选项会随机重排。
- 明确材料缺漏、疑义和 OCR 风险。材料不足就少出题，不为凑题量重复同义问法。先出小样再扩展，保留可核对的来源。不要把教师、学生个人信息或绝对路径写入来源。
- 用 `draft` 和 `enabled: false` 保存待核实题。Agent 对照材料核实后可用 `agent_verified`，只有教师逐题认定的题才用 `teacher_approved`。未确认的内容不要冒充已审核。全是草稿的文件只做格式校验，不能切换为课堂题库。

## 可直接照着写的 JSON

[完整六题模板](../content/templates/questions-template.json)包含四选一和判断题。UTF-8 编码，顶层是非空数组。一份文件可包含多科。

```json
[
  {
    "id": "LOCAL-G7-MATH-ABS-001",
    "revision": 1,
    "subject_id": "math",
    "type": "single_choice",
    "stem": "数轴上，表示 −4 的点到原点的距离是多少个单位长度？",
    "options": [
      {"id": "opt1", "text": "−4"},
      {"id": "opt2", "text": "0"},
      {"id": "opt3", "text": "4"},
      {"id": "opt4", "text": "8"}
    ],
    "correct_option_id": "opt3",
    "explanation": "数轴上一个点到原点的距离等于对应数的绝对值，|−4| = 4。",
    "knowledge_point_ids": ["g7-math-absolute"],
    "source": {"description": "项目自编示范题", "reference": "七年级数学 · 绝对值"},
    "review_status": "agent_verified",
    "enabled": true
  }
]
```

- `id` 使用 `LOCAL-` 加短标识，仅用英文字母、数字、点、短横线或下划线。不同年级、单元、学科分配不同前缀。同题保留 ID，修改题干、选项、答案或解析时将 `revision` 加 1，不能回退。同一份文件每个 ID 仅出现一次。换学科用新题号。
- `single_choice` 必须有四个不同选项。`true_false` 必须按“正确”“错误”的顺序给出两个选项。`correct_option_id` 填对应选项的 ID。题干、选项、解析、知识点与 `source.description` 不可留空。来源的 `reference` 建议写“材料名 · 第几页 / 第几节”。
- 科目取下表中的编号。仅有启用题目的科目才会出现在选择界面，“全科挑战”只从当前题库混合抽题。

| 科目 | 编号 | 科目 | 编号 |
| --- | --- | --- | --- |
| 语文 | `chinese` | 数学 | `math` |
| 英语 | `english` | 物理 | `physics` |
| 化学 | `chemistry` | 生物 | `biology` |
| 历史 | `history` | 地理 | `geography` |
| 政治 | `politics` | 道德与法治 | `ethics` |
| 科学 | `science` | 信息科技 | `technology` |

校验、预览、导入和回退步骤见 [AGENTS.md](../AGENTS.md)。每次只启用本次文件中通过审核且启用的题，旧题及对局记录保留。原来的错题若不在当前范围内，不进入新练习。
