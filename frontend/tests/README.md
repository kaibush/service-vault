# 笔记浏览器回归

`notes-browser.cjs` 使用 Chromium 和 Puppeteer Core，覆盖阅读/编辑/分栏反复切换、撤销重做、工具栏、草稿迁移与恢复、模板/空白创建、服务端保存、手机布局及抽屉。运行时会创建一篇测试笔记，并在结束时删除这篇笔记。请使用已经初始化的测试实例和测试账号。

先将 `puppeteer-core` 安装在独立工具目录中，再设置环境变量：

- `VAULT_TEST_URL`：测试实例地址。
- `VAULT_TEST_USERNAME`、`VAULT_TEST_PASSWORD`：测试账号。
- `PUPPETEER_MODULE`：`puppeteer-core` 的绝对路径；省略时按 Node 模块规则查找。
- `CHROMIUM_PATH`：Chromium 路径，默认 `/usr/bin/chromium`。
- `VAULT_TEST_ARTIFACTS`：截图及 JSON 报告目录，默认 `/tmp/service-vault-notes-tests`。

从仓库根目录执行 `node frontend/tests/notes-browser.cjs`。脚本使用独立浏览器上下文，不会读取日常浏览器中的草稿。


# 可编排账号表格浏览器回归

`accounts-browser.cjs` 覆盖原账号兼容、三种表格模板、自定义选项/数字默认值、字段顺序、升降序排序、单元格编辑与取消、必填开关的关闭状态、密码遮罩与查看、刷新恢复、列重命名/宽度/隐藏、搜索、手机端字段定位和隐藏字段编辑，以及记录/列/表删除的确认和取消。另验证原字段改为密码后，旧接口保存其他内容仍保留密码与自定义字段，刷新后保持遮罩；覆盖新建项目、项目列与记录隔离、项目切换、刷新恢复和手机端项目选择。沿用上述环境变量，执行 `node frontend/tests/accounts-browser.cjs`。

此脚本会创建测试项目和原有账号，并修改项目账号表结构，必须使用可丢弃的独立测试实例；测试新建的自定义表格会在成功结束时删除。截图和报告默认保存到 `/tmp/service-vault-account-tables-tests`。
