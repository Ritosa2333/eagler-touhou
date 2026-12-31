# 运维入口

| 命名约定 | 检查方式 |
| --- | --- |
| Python 用 `snake_case`，Shell 和 PowerShell 用 `kebab-case`。写明动作和对象，或领域和职责。 | CI 运行 `check_operation_names.py`，检查分词、大小写和泛称结尾。评审时核对名称是否符合实际职责。 |
| 主机和地址留在配置里。只有依赖特定平台接口的实现才带平台名。 | 评审核对调用方、部署路径和调度命令。 |
