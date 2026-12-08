/**
 * 训练服务的错误（训练场第 1 步，11-06）：status 是 HTTP 状态码，app.js 的错误处理按它返回，message 原样给前端看。
 */

/** 训练服务抛的错误：message 给前端看（中文），status 是 HTTP 状态码（默认 400） */
export class TrainingError extends Error {
  // message 返回给前端；status 是 HTTP 状态码
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
