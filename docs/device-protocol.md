# 双端短时状态协议草案 · v7

[返回首页](../README.md) · [字段校验](../src/life/device07.js) · [隔离接收器](../src/life/receiver07.js) · [测试](../test/receiver.test.js)

面向 Android 0.7.0 接口实验。公开版只回放模拟数据，没有设备采集、文件监听、联网或消息发送。协议只回答“两个设备是否在这段时间里持续提供可打扰的空闲证据”。

## 合成样例

```json
{
  "v": 7,
  "seq": 61,
  "state": "idle",
  "since": 1999998200000,
  "at": 2000000000000,
  "expires": 2000000090000,
  "interruptible": true,
  "confidence": 0.98,
  "focus": false,
  "broken": false
}
```

严格接收以上十个字段。设备类型 `phone` 或 `pc` 由外部可信通道传入，不采信载荷自己声明的身份。示例里的时间是虚拟时间。

| 字段 | 规则 |
| --- | --- |
| v、seq | 版本固定为 7。每台设备使用正整数递增序号。 |
| since、at、expires | Unix 毫秒时间。0 < since ≤ at ≤ 当前时间 < expires。有效期最长 90 秒。 |
| state | idle、active、work、study、meeting、interview、protected、entertainment、rest、unknown |
| interruptible、focus、broken | 布尔值，分别表示可打扰、正在专注、连续性中断。 |
| confidence | 0 到 1。合格空闲证据要求至少 0.9。 |

## 发送端建议

在设备本地归类，测试使用 30 秒步长。缺权限、计时器中断或状态不可靠时显式报告未知或中断。保留单调递增的序号。不得附加应用明细、窗口标题、网址、输入内容、账号、位置或聊天记录。生产接入前需要独立验证设备来源和用户授权。

## 接收端行为

`accept(device, packet, verified, now)` 只接受通过通道验证且时序有效的包。只有空闲、可打扰、未专注、未中断、达到置信阈值时才积累证据。断序、状态变化或连续性丢失后重新累计。首包自述的历史时长不能补齐接收端缺失的观测。

`continuous(now, from)` 要求从指定起点到现在至少 30 分钟，且两台设备均有覆盖这段时间的连续新鲜证据。使用这一布尔结果前仍需单独判断本人有无回复、时间窗口、授权、冷却和额度。无消息、设备离线或只有历史统计时，不推断用户正在休息或空闲。
