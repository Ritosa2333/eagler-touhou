# 参与开发

## 1. 检出仓库

先按[工作区指南](WORKSPACE.md)选择组件。平台支持情况见[原生启动器](native/docs/platforms.md)和 [Web 开发指南](launcher/docs/DEVELOPMENT.md)。

准备 Git 和 Node.js 24。原生启动器使用 [Flutter](native/README.md#本地运行)，Web 启动器使用 Bun 1.4.4。在 GitHub 上 fork 仓库，把 `YOUR-NAME` 换成你的账号后运行：

```sh
git clone --filter=blob:none --sparse https://github.com/YOUR-NAME/eagler-touhou.git
cd eagler-touhou
git sparse-checkout set tools launcher/config
node tools/workspace.mjs select frontend
git remote add upstream https://github.com/Ritosa2333/eagler-touhou.git
git switch -c your-change
```

## 2. 运行要改的组件

| 要改什么 | 从仓库根目录开始 |
| --- | --- |
| 原生启动器 | 先运行 `git sparse-checkout add native`，再按[本地运行](native/README.md#本地运行)启动 Flutter。要进入游戏，另按[平台说明](native/docs/platforms.md)准备对应的游戏运行库和原作资源。 |
| Web 启动器 | 运行 `bun install --cwd launcher --frozen-lockfile --ignore-scripts`，再运行 `bun run dev`。打开终端显示的地址，看到书库即可以开始改。 |
| 游戏普通版或多人版 | 在[作品目录](ports/README.md)选作品和版本。用 `node tools/workspace.mjs select th10 --variant=both` 检出源码，把 `th10` 换成你的作品。按本作指南构建并启动一次。 |
| 启动器与游戏的交互 | 按[启动流程](docs/adaptation/README.md#先跑一个完整的启动流程)从作品详情页进入游戏，核对设置生效和退出恢复。 |
| 共享运行库 | 按[公共库开发指南](common/README.md)运行对应检查。 |
| Relay | 运行 `git sparse-checkout add services/relay`，再按[服务开发指南](services/relay/README.md)启动。 |

## 3. 修改代码和验收记录

同一个需求只维护一份规则。先查[产品目录](common/contracts/product-catalog.mjs)、[适配项](docs/adaptation/README.md#逐项适配)和实际调用方。

- **判断哪些行为应共用。** 比较不同作品在相同输入下应得到的结果。对项目新增的玩法，旧代码和旧测试之间的分歧需要按玩法目标解决。保留差异时，在对应功能旁说明触发条件和原因。
- **保护单机玩法。** 多人改动不应改变普通版的玩法、成绩或录像。需要改普通版接口时，说明同一输入为何仍会产生相同结果，再用原有场景验证。
- **决定规则放在哪里。** 能自动判断的限制优先交给现有检查。比如[共享库检查](common/tests/architecture.test.mjs)会查反向引用作品的代码。需要人工判断的通用原则写在这里。代码已说明的细节无需另写文档。

### 记录改动

- 修改共用接口时，按[目录映射](launcher/config/workspace.json)和[构建配方](launcher/config/runtime-builds.json)核对两种模式的调用方与测试。
- 新增作品源码时，按[迁移指南](docs/migration/README.md)登记来源提交、子树连接点和导出基点。准备 Python 并提交代码和来源登记，再运行：

  ```sh
  git fetch upstream main
  python tools/ports/check-history.py --base upstream/main
  ```

### 普通版与 MP 怎么提交

先查[作品目录](ports/README.md)和两版构建实际使用的源码。共用源码的改动在原处提交，分目录维护历史的作品按[同步指南](docs/adaptation/port-sync.md#下一次提交与同步)接收普通版修复。两版都要验证。补丁自动合入时，也要检查多人逻辑是否仍经过修复的路径。

## 4. 按改动范围跑检查

| 改动 | 检查 |
| --- | --- |
| 文档 | 在仓库根目录运行 `npm run docs:check`。新增或移动文档时，先运行 `npm run docs:index`。 |
| 原生启动器 | 在 `native/` 运行 `flutter analyze` 和 `flutter test --concurrency=1`，再从受影响平台的实际入口复验。 |
| Web 启动器 | 在仓库根目录依次运行 `bun run lint`、`bun run i18n:check`、`bun run typecheck`、`bun run build` 和 `bun run test`。 |
| 游戏 | 按[各作开发指南](ports/README.md)编译，验证受影响的操作并更新对应的 `ADAPTATION.md`。使用[验收模板](docs/adaptation/record-template.md)记录作品、模式、构建和结果。 |
| 共享库或服务 | 从[工作区指南](WORKSPACE.md#验证改动)进入组件检查。 |

实验、压测和部署记录连同配套文件放进 `archive/<主题-日期>/`。开发指南引用旧结果时，链接到原记录，注明验证过的版本和范围。

## 5. 提交与合并

- 外部贡献者从 fork 向上游 `main` 提交 [PR](.github/PULL_REQUEST_TEMPLATE.md)。协作者需要审核时也使用 PR。
- 有直推权限的协作者可先推到 `ci/<主题>` 运行[检查](.github/workflows/ci.yml)。通过后将同一提交推到 `main`，再删除临时分支。
- 导入作品或同步目录历史时选择 `Create a merge commit`，保留双方父链。合入后核对[来源提交](docs/migration/README.md)或[同步结果](docs/adaptation/port-sync.md#下一次提交与同步)。
- [迁入旧分支改动](docs/history/README.md#转入旧分支改动)前先查源码归属。父链已断时，按[恢复来源历史](docs/history/README.md#恢复来源历史)处理。
