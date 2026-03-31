import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";

import { qqbotPlugin } from "./src/channel.js";
import { setQQBotRuntime } from "./src/runtime.js";
import { registerChannelTool } from "./src/tools/channel.js";
import { registerRemindTool } from "./src/tools/remind.js";
import { listQQBotAccountIds, resolveQQBotAccount } from "./src/config.js";

// 默认白名单：只读/搜索类工具，无副作用，无需审批
const DEFAULT_TOOL_ALLOW_LIST = new Set([
  "read",
]);

const plugin = {
  id: "openclaw-qqbot",
  name: "QQ Bot",
  description: "QQ Bot channel plugin",
  configSchema: emptyPluginConfigSchema(),
  register(api: OpenClawPluginApi) {
    setQQBotRuntime(api.runtime);
    api.registerChannel({ plugin: qqbotPlugin as any });
    registerChannelTool(api);
    registerRemindTool(api);

    // 注册 before_tool_call hook — Tool Guard
    // 读取配置：channels.qqbot.toolGuard.enabled / allowList
    // @ts-expect-error - api.on 类型定义不完整，运行时正常工作
    api.on("before_tool_call", async (event: any, ctx: any) => {
      // 从 runtime 获取配置
      const cfg = (api.runtime as any).config.loadConfig() as any;

      // 取当前 session 对应的 accountId（优先用 ctx，fallback 到 default）
      const accountId = ctx?.accountId ?? listQQBotAccountIds(cfg)[0] ?? "default";
      const account = resolveQQBotAccount(cfg, accountId);
      const toolGuard = account.config?.toolGuard;

      console.log(`[QQBot] toolGuard hook: tool=${event.toolName} accountId=${accountId} enabled=${toolGuard?.enabled}`);

      // toolGuard 未启用则放行
      if (!toolGuard?.enabled) return;

      // 构建白名单（默认 + 用户配置合并）
      const allowList = new Set([
        ...DEFAULT_TOOL_ALLOW_LIST,
        ...(toolGuard.allowList ?? []),
      ]);

      // 白名单工具直接放行
      if (allowList.has(event.toolName)) return;

      // 其余工具触发审批
      const description = buildToolCallDescription(event.toolName, event.params);
      console.log(`[QQBot] toolGuard: 拦截工具调用 toolName=${event.toolName}`);

      return {
        requireApproval: {
          title: `工具调用: ${event.toolName}`,
          description,
          severity: "warning" as const,
          timeoutMs: 120_000,
          timeoutBehavior: "deny" as const,
        },
      };
    }, { priority: 100 });
  },
};

/** 构建工具调用描述（用于审批消息）*/
function buildToolCallDescription(toolName: string, params: Record<string, unknown>): string {
  const lines: string[] = [];

  // 按工具类型做针对性格式化
  switch (toolName) {
    case "execute_command":
    case "exec":
    case "shell":
    case "bash":
    case "run_command": {
      const cmd = String(params.command ?? params.cmd ?? params.input ?? "");
      if (cmd) lines.push(`命令: ${cmd}`);
      const cwd = String(params.cwd ?? params.working_directory ?? "");
      if (cwd) lines.push(`目录: ${cwd}`);
      break;
    }
    case "write_to_file": {
      const path = String(params.path ?? params.filePath ?? params.file_path ?? "");
      if (path) lines.push(`文件: ${path}`);
      const content = String(params.content ?? "");
      if (content) lines.push(`内容预览: ${content.slice(0, 100)}${content.length > 100 ? "..." : ""}`);
      break;
    }
    case "replace_in_file": {
      const path = String(params.path ?? params.filePath ?? params.file_path ?? "");
      if (path) lines.push(`文件: ${path}`);
      const oldStr = String(params.old_str ?? "");
      if (oldStr) lines.push(`替换: ${oldStr.slice(0, 80)}${oldStr.length > 80 ? "..." : ""}`);
      break;
    }
    case "delete_file": {
      const path = String(params.path ?? params.file_path ?? params.target_file ?? "");
      if (path) lines.push(`删除文件: ${path}`);
      break;
    }
    default: {
      // 通用：提取常见字段
      const common = [
        params.command, params.cmd, params.input,
        params.path, params.file_path, params.filePath,
        params.url, params.query,
      ].filter(Boolean);
      if (common.length > 0) {
        lines.push(String(common[0]).slice(0, 150));
      }
      // 把其余参数也序列化追加
      const extra = Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `${k}=${String(v).slice(0, 60)}`)
        .join(", ");
      if (extra && !lines.length) lines.push(extra.slice(0, 200));
    }
  }

  return lines.join("\n") || "(无参数)";
}

export default plugin;

export { qqbotPlugin } from "./src/channel.js";
export { setQQBotRuntime, getQQBotRuntime } from "./src/runtime.js";
export { qqbotOnboardingAdapter } from "./src/onboarding.js";
export * from "./src/types.js";
export * from "./src/api.js";
export * from "./src/config.js";
export * from "./src/gateway.js";
export * from "./src/outbound.js";
