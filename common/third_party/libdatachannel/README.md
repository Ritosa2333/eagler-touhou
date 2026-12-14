# 原生 WebRTC 依赖补丁

联机 Relay 配置了 NAT4 观测节点时，原生构建通过 libjuice 的同一个 ICE UDP socket 访问三个 STUN 端点。普通单 STUN 建连沿用 libjuice 的地址选择。

按需 TURN 要求 libjuice 只为本端 TURN 中继候选建立 ICE 配对。原生端使用包含此能力的依赖构建时才会协商按需模式。

Windows 构建把 UDP 轮询和 ICE 地址解析提交到系统线程池，避免信令同步等待线程创建。

Windows MinGW 在线程退出时可能重复销毁线程局部的 `std::seed_seq`。随机引擎初始化完成后立即释放种子序列，线程只持有引擎。更新补丁后需重新构建房间依赖。

WebSocket TLS 沿用 SDK 的证书链与主机名校验。补丁移除 Windows 跳过校验的分支，共用宿主导入系统根证书，缺少证书时拒绝连接。Windows 房间构建要求带 `RTC_HAS_VERIFIED_WEBSOCKET_TLS` 的 SDK。

在专用依赖目录中取出带子模块的 libdatachannel `bdc5ff28e9d3b863144c94a677ecf5bf043aaf15`。该版本固定 libjuice `b89c792e3612faf2f12cf35bcc56857313a06be3`。将该目录的绝对路径赋给 `$rtcSource`，从本仓库根目录应用补丁，再将此目录作为各作的 libdatachannel 源码依赖。

```powershell
$patch = (Resolve-Path common/third_party/libdatachannel).Path
git -C $rtcSource apply "$patch/libdatachannel.patch"
git -C "$rtcSource/deps/libjuice" apply "$patch/libjuice.patch"
```

关闭 WebRTC 时，[NativeWebSocket.cmake](../../cmake/NativeWebSocket.cmake) 使用同一份已应用 libdatachannel 补丁的源码，只编译 WebSocket 和 TLS 所需的文件。它在构建目录中复制 `src/impl/init.cpp`，再应用 [websocket-only.patch](websocket-only.patch) 去掉 ICE、DTLS、SCTP 的初始化和清理。SDK 源目录不受影响。MinGW 构建还会检查 `utils.hpp` 的随机种子修复，旧版本可能在连接线程退出时重复析构。

以上补丁按对应上游项目的 MPL-2.0 许可提供。
