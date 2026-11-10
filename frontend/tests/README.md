# 笔记浏览器回归

`notes-browser.cjs` 使用 Chromium 和 Puppeteer Core，覆盖阅读/编辑/分栏反复切换、撤销重做、工具栏、草稿迁移与恢复、模板/空白创建、服务端保存、手机布局及抽屉。运行时会创建一篇测试笔记，并在结束时删除这篇笔记。请使用已经初始化的测试实例和测试账号。

先将 `puppeteer-core` 安装在独立工具目录中，再设置环境变量：

- `VAULT_TEST_URL`：测试实例地址。
- `VAULT_TEST_USERNAME`、`VAULT_TEST_PASSWORD`：测试账号。
- `PUPPETEER_MODULE`：`puppeteer-core` 的绝对路径；省略时按 Node 模块规则查找。
- `CHROMIUM_PATH`：Chromium 路径，默认 `/usr/bin/chromium`。
- `VAULT_TEST_ARTIFACTS`：截图及 JSON 报告目录，默认 `/tmp/service-vault-notes-tests`。

从仓库根目录执行 `node frontend/tests/notes-browser.cjs`。脚本使用独立浏览器上下文，不会读取日常浏览器中的草稿。
