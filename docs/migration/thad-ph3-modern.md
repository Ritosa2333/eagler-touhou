# 东方鸟王国 Web 运行时的源码来源

《東方鳥王国 ～ Assassination Dictatorship.》1.10a 由まりもmarimoチャンネル制作。Web 单机版基于 [ph3-modern 的固定提交](https://github.com/Ritosa2333/ph3-modern/commit/12ac7141b5cdcd9cabd4479ef76e6453f19fcdf3)，通过 SDL3 和 WebGL2 运行 1.10a 脚本。构建脚本验证归档 SHA-256，再按文件名顺序应用 Web 适配补丁。引擎许可随固定版本源码提供。[构建脚本](../../tools/ports/thad/tools/build_engine.py)

启动器的 `thad` 目录项面向测试构建和本地包导入。游戏进度和录像在 `/savethad` 下持久化，启动器从本机的 `scoremg5.dat` 读取通关状态和排行榜分数。[本机联调](../../tools/ports/thad/README.md)
