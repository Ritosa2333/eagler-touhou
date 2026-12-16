# TH12 练习入口

原生 Practice 由标题场景和 StageFlow 管理。网页录像尾块使用同一组有符号 32 位字段，分数以两个字保存。版本 1 的 20 字记录可直接读取。新增的五个字依次为 sp_phase 和四个弧度参数的 IEEE 754 位模式，旧记录缺省为零。DS12 为灵梦 A 跨关数据的独立字段。

单人运行时从 common/third_party/thprac 的 thprac_th12.cpp 构建紫版菜单和关卡逻辑。portable/sources.json 指定静态挂接单元。设置 TH12_HOOK_BINDER 为本机 cpp-hooks 的路径。CMake 和 scripts/build.mjs 都使用原始游戏源码生成翻译单元。src/wasm/PracticeUi.cpp 传递输入、字体和 ImDrawData，浏览器和 SDL 共享同一组控件。TH12_ENABLE_THPRAC 关闭时游戏库仅编译普通单元。
