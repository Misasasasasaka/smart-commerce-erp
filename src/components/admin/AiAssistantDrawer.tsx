"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface AiMetricCard {
  label: string;
  value: string;
  hint?: string;
  tone?: "primary" | "warning" | "danger" | "success";
}

interface PurchaseOrderDraftItem {
  skuCode: string;
  productName: string;
  category: string;
  warehouse: string;
  currentStock: number;
  safetyStock: number;
  quantity: number;
  unit: string;
  unitCost: number;
  estimatedAmount: number;
  supplierId: string;
  supplierName: string;
  expectedDate: string;
}

interface AiPendingAction {
  actionId: string;
  draftToken: string;
  expiresAt?: string;
  type: "CREATE_PURCHASE_ORDERS";
  title: string;
  summary: string;
  totalQuantity: number;
  totalAmount: number;
  items: PurchaseOrderDraftItem[];
}

interface ActionExecutionRecord {
  status: "confirmed" | "error";
  message: string;
  createdPoNos?: string[];
  totalAmount?: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  cards?: AiMetricCard[];
  pendingAction?: AiPendingAction;
  mode?: string;
  timestamp?: string;
}

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  pageContext: string;
}

const STORAGE_KEY = "smart-commerce-erp:ai-chat-history:v1";
const ACTION_STATE_KEY = "smart-commerce-erp:ai-action-state:v1";

function createWelcomeMessage(pageContext: string): ChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    content: `你好！我是智联云 **AI 智能助手**（当前页面：\`${pageContext || "电商工作台"}\`）。我已直连平台真实数据库，支持实时查数、多维经营分析，以及 **确认式创建低库存采购补货单**。`,
  };
}

function getContextQuickPrompts(pageContext: string): string[] {
  const ctx = (pageContext || "").toLowerCase();

  if (ctx.includes("库存") || ctx.includes("仓储") || ctx.includes("采购") || ctx.includes("供应商") || ctx.includes("流水")) {
    return [
      "帮我把低库存商品生成一张采购补货单",
      "哪些商品低于安全库存，给出补货建议",
      "当前采购订单待审批和总额情况如何？",
      "分析各仓库缺货风险并给出优先级",
    ];
  }
  if (ctx.includes("售后") || ctx.includes("退款") || ctx.includes("评价")) {
    return [
      "帮我查看待审核的售后退款订单",
      "售后退款主要原因分布和改进建议",
      "帮我把低库存商品生成一张采购补货单",
      "当前累计售后退款金额是多少？",
    ];
  }
  if (ctx.includes("订单") || ctx.includes("发货") || ctx.includes("会员")) {
    return [
      "当前有多少待发货和待审核订单？",
      "汇报今日销售订单总额与履约状态",
      "帮我查看待审核的售后退款订单",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }
  if (ctx.includes("商品") || ctx.includes("分类") || ctx.includes("品牌") || ctx.includes("内容")) {
    return [
      "为热销商品生成一组高转化卖点文案",
      "推荐当前热销的高销量商品",
      "哪些商品低于安全库存，给出补货建议",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }
  if (ctx.includes("财务") || ctx.includes("预算") || ctx.includes("交易流水")) {
    return [
      "分析本月财务预算执行与毛利情况",
      "汇报今日平台核心经营数据摘要",
      "当前采购订单待审批和总额情况如何？",
      "帮我把低库存商品生成一张采购补货单",
    ];
  }
  if (ctx.includes("商城") || ctx.includes("导购") || ctx.includes("store")) {
    return [
      "推荐几款热门通勤好物",
      "有哪些热销商品可以立即发货？",
      "为热销商品生成一组高转化卖点文案",
      "帮我查看待审核的售后退款订单",
    ];
  }
  if (ctx.includes("用户") || ctx.includes("角色") || ctx.includes("菜单") || ctx.includes("配置") || ctx.includes("系统")) {
    return [
      "查看当前系统用户数量与 RBAC 角色概览",
      "帮我把低库存商品生成一张采购补货单",
      "汇报今日平台核心经营数据摘要",
      "哪些商品低于安全库存，给出补货建议",
    ];
  }

  return [
    "帮我把低库存商品生成一张采购补货单",
    "哪些商品低于安全库存，给出补货建议",
    "帮我查看待审核的售后退款订单",
    "分析本月财务预算执行与毛利情况",
  ];
}

function formatCny(amount: number): string {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * 安全的轻量 Markdown 渲染器（纯 React 节点，无 dangerouslySetInnerHTML，支持加粗、行内代码、代码块与列表）
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${match.index}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${match.index}`}
          className="px-1.5 py-0.5 mx-0.5 rounded text-[12px] font-mono"
          style={{
            backgroundColor: "var(--el-fill-color-light)",
            color: "var(--el-color-primary)",
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function MarkdownContent({ content, isUser }: { content: string; isUser: boolean }) {
  if (isUser) {
    return <div className="whitespace-pre-wrap">{content}</div>;
  }

  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2">
      {segments.map((segment, segIdx) => {
        if (segment.startsWith("```") && segment.endsWith("```")) {
          const codeBody = segment.replace(/^```[^\n]*\n?/, "").replace(/```$/, "");
          return (
            <pre
              key={`code-${segIdx}`}
              className="p-3 rounded-lg text-xs font-mono overflow-x-auto border"
              style={{
                backgroundColor: "var(--el-bg-color-page)",
                borderColor: "var(--el-border-color-light)",
                color: "var(--el-text-color-primary)",
              }}
            >
              <code>{codeBody}</code>
            </pre>
          );
        }

        const lines = segment.split("\n");
        const blocks: React.ReactNode[] = [];
        let listItems: Array<{ ordered: boolean; text: string }> = [];

        const flushList = (keySuffix: number) => {
          if (listItems.length === 0) return;
          const ordered = listItems[0].ordered;
          const ListTag = ordered ? "ol" : "ul";
          blocks.push(
            <ListTag
              key={`list-${segIdx}-${keySuffix}`}
              className={`space-y-1 pl-4 ${ordered ? "list-decimal" : "list-disc"}`}
            >
              {listItems.map((li, i) => (
                <li key={i} className="leading-relaxed">
                  {renderInlineMarkdown(li.text)}
                </li>
              ))}
            </ListTag>
          );
          listItems = [];
        };

        lines.forEach((rawLine, lineIdx) => {
          const line = rawLine.trim();
          if (!line) {
            flushList(lineIdx);
            return;
          }
          const bulletMatch = line.match(/^[-*]\s+(.+)$/);
          const orderedMatch = line.match(/^\d+\.\s+(.+)$/);

          if (bulletMatch) {
            if (listItems.length > 0 && listItems[0].ordered) flushList(lineIdx);
            listItems.push({ ordered: false, text: bulletMatch[1] });
          } else if (orderedMatch) {
            if (listItems.length > 0 && !listItems[0].ordered) flushList(lineIdx);
            listItems.push({ ordered: true, text: orderedMatch[1] });
          } else {
            flushList(lineIdx);
            blocks.push(
              <p key={`p-${segIdx}-${lineIdx}`} className="leading-relaxed">
                {renderInlineMarkdown(line)}
              </p>
            );
          }
        });
        flushList(lines.length);

        return <React.Fragment key={`seg-${segIdx}`}>{blocks}</React.Fragment>;
      })}
    </div>
  );
}

function getCardToneColor(tone?: AiMetricCard["tone"]): string {
  switch (tone) {
    case "danger":
      return "#ef4444";
    case "warning":
      return "#f59e0b";
    case "success":
      return "#10b981";
    default:
      return "var(--el-color-primary)";
  }
}

export function AiAssistantDrawer({ open, onClose, pageContext }: AiAssistantDrawerProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [createWelcomeMessage(pageContext)]);
  const [actionStates, setActionStates] = useState<Record<string, ActionExecutionRecord>>({});
  const [submittingActionId, setSubmittingActionId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const quickPrompts = useMemo(() => getContextQuickPrompts(pageContext), [pageContext]);

  // 每次打开抽屉或组件挂载时核验当前服务端登录账号，按用户隔离 localStorage 并清除旧共享缓存，杜绝跨账号信息泄漏
  useEffect(() => {
    let active = true;
    try {
      if (sessionUserId) window.localStorage.removeItem(`${STORAGE_KEY}:${sessionUserId}`);
      window.localStorage.removeItem(ACTION_STATE_KEY);
    } catch {
      // ignore
    }

    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const uid: string | null = data?.authenticated && data?.user?.id ? String(data.user.id) : null;
        setSessionUserId(uid);
        if (!uid) {
          setMessages([createWelcomeMessage(pageContext)]);
          setActionStates({});
          setHydrated(true);
          return;
        }
        try {
          const userMsgKey = `${STORAGE_KEY}:${uid}`;
          const userActKey = `${ACTION_STATE_KEY}:${uid}`;
          const savedMessages = window.localStorage.getItem(userMsgKey);
          if (savedMessages) {
            const parsed = JSON.parse(savedMessages);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setMessages(parsed);
            } else {
              setMessages([createWelcomeMessage(pageContext)]);
            }
          } else {
            setMessages([createWelcomeMessage(pageContext)]);
          }
          const savedActions = window.localStorage.getItem(userActKey);
          if (savedActions) {
            const parsedActions = JSON.parse(savedActions);
            setActionStates(parsedActions && typeof parsedActions === "object" ? parsedActions : {});
          } else {
            setActionStates({});
          }
        } catch {
          setMessages([createWelcomeMessage(pageContext)]);
          setActionStates({});
        } finally {
          setHydrated(true);
        }
      })
      .catch(() => {
        if (!active) return;
        setSessionUserId(null);
        setMessages([createWelcomeMessage(pageContext)]);
        setActionStates({});
        setHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [open, pageContext]);

  useEffect(() => {
    if (!hydrated || !sessionUserId) return;
    try {
      window.localStorage.setItem(`${STORAGE_KEY}:${sessionUserId}`, JSON.stringify(messages.slice(-40)));
    } catch {
      // 忽略
    }
  }, [messages, hydrated, sessionUserId]);

  // 仅持久化已最终确认完成的 action 状态（按用户隔离），避免将临时错误或处理中状态永久锁定
  useEffect(() => {
    if (!hydrated || !sessionUserId) return;
    try {
      const confirmedOnly: Record<string, ActionExecutionRecord> = {};
      for (const [k, v] of Object.entries(actionStates)) {
        if (v.status === "confirmed") {
          confirmedOnly[k] = v;
        }
      }
      window.localStorage.setItem(`${ACTION_STATE_KEY}:${sessionUserId}`, JSON.stringify(confirmedOnly));
    } catch {
      // 忽略
    }
  }, [actionStates, hydrated, sessionUserId]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, open]);

  if (!open) return null;

  function handleClearHistory() {
    const initial = [createWelcomeMessage(pageContext)];
    setMessages(initial);
    try {
      if (sessionUserId) window.localStorage.removeItem(`${STORAGE_KEY}:${sessionUserId}`);
    } catch {
      // 忽略
    }
  }

  async function sendQuestion(text: string) {
    const q = text.trim();
    if (!q || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
      timestamp: new Date().toISOString(),
    };

    const recentHistory = messages
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: q,
          pageContext,
          history: recentHistory,
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.reply || data.error || "暂时无法获取回答，请稍后再试。",
          cards: Array.isArray(data.cards) ? data.cards : undefined,
          pendingAction: data.pendingAction || undefined,
          mode: data.mode,
          timestamp: data.timestamp || new Date().toISOString(),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: "网络请求失败，请确认本地服务正常运行。",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmPurchaseAction(action: AiPendingAction) {
    if (submittingActionId || actionStates[action.actionId]?.status === "confirmed") {
      return;
    }

    setSubmittingActionId(action.actionId);
    try {
      const res = await fetch("/api/ai/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actionId: action.actionId,
          draftToken: action.draftToken,
          type: action.type,
          items: action.items.map((item) => ({
            skuCode: item.skuCode,
            quantity: item.quantity,
            expectedDate: item.expectedDate,
          })),
        }),
      });
      const data = await res.json();

      if (res.ok) {
        const createdPoNos = Array.isArray(data.createdOrders)
          ? data.createdOrders.map((po: { poNo: string }) => po.poNo)
          : [];
        setActionStates((prev) => ({
          ...prev,
          [action.actionId]: {
            status: "confirmed",
            message: `已正式写入 ${data.count} 张采购单（待审批）`,
            createdPoNos,
            totalAmount: data.totalAmount,
          },
        }));
      } else if (res.status === 409 && data.alreadyCompleted === true) {
        setActionStates((prev) => ({
          ...prev,
          [action.actionId]: {
            status: "confirmed",
            message: data.error || "该采购草稿已确认创建，无需重复提交",
          },
        }));
      } else if (res.status === 409 && data.inProgress === true) {
        // 另一标签页或并发请求正在处理中，不得误判为已成功确认
        setActionStates((prev) => ({
          ...prev,
          [action.actionId]: {
            status: "error",
            message: data.error || "该采购草稿正在处理中，请稍候刷新确认结果",
          },
        }));
      } else if (res.status === 401 || res.status === 403) {
        setActionStates((prev) => ({
          ...prev,
          [action.actionId]: {
            status: "error",
            message: `${data.error || "需要服务端登录并具备采购/AI操作权限"}（请前往「系统与 AI 配置」或「用户管理」完成登录）`,
          },
        }));
      } else {
        setActionStates((prev) => ({
          ...prev,
          [action.actionId]: {
            status: "error",
            message: data.error || "写入采购单失败，请稍后重试",
          },
        }));
      }
    } catch {
      setActionStates((prev) => ({
        ...prev,
        [action.actionId]: {
          status: "error",
          message: "网络异常，未能完成采购单写入",
        },
      }));
    } finally {
      setSubmittingActionId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
      <div
        className="w-full max-w-lg h-full shadow-2xl flex flex-col border-l"
        style={{
          backgroundColor: "var(--el-bg-color)",
          borderColor: "var(--el-border-color-light)",
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between"
          style={{
            backgroundColor: "var(--el-bg-color)",
            borderColor: "var(--el-border-color-light)",
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#1677ff] text-white flex items-center justify-center shadow-sm shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div
                className="font-semibold text-sm flex items-center gap-1.5"
                style={{ color: "var(--el-text-color-primary)" }}
              >
                <span className="truncate">智联云 AI Copilot</span>
                <span
                  className="text-[11px] px-1.5 py-0.5 rounded font-normal shrink-0"
                  style={{
                    backgroundColor: "var(--el-color-primary-light-9)",
                    color: "var(--el-color-primary)",
                  }}
                >
                  实时数据库
                </span>
              </div>
              <div className="text-xs truncate" style={{ color: "var(--el-text-color-secondary)" }}>
                当前上下文：{pageContext || "电商工作台"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleClearHistory}
              title="清空会话"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs transition hover:opacity-80"
              style={{
                color: "var(--el-text-color-secondary)",
                backgroundColor: "var(--el-fill-color-light)",
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清空</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭 AI 助手"
              className="p-1.5 rounded-lg transition hover:opacity-80"
              style={{ color: "var(--el-text-color-secondary)" }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div
          className="flex-1 overflow-y-auto p-4 space-y-4"
          style={{ backgroundColor: "var(--el-bg-color-page)" }}
        >
          {messages.map((m) => {
            const actionRecord = m.pendingAction ? actionStates[m.pendingAction.actionId] : undefined;
            const isSubmittingThis = Boolean(
              m.pendingAction && submittingActionId === m.pendingAction.actionId
            );

            return (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === "user" ? "bg-[#1677ff] text-white rounded-br-sm" : "border rounded-bl-sm shadow-sm"
                  }`}
                  style={
                    m.role === "assistant"
                      ? {
                          backgroundColor: "var(--el-bg-color)",
                          borderColor: "var(--el-border-color-light)",
                          color: "var(--el-text-color-primary)",
                        }
                      : undefined
                  }
                >
                  <MarkdownContent content={m.content} isUser={m.role === "user"} />

                  {/* Structured Metric Cards */}
                  {m.cards && m.cards.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 gap-2">
                      {m.cards.map((c, ci) => (
                        <div
                          key={ci}
                          className="rounded-lg border px-3 py-2 flex items-center justify-between gap-2"
                          style={{
                            backgroundColor: "var(--el-fill-color-light)",
                            borderColor: "var(--el-border-color-light)",
                          }}
                        >
                          <div className="min-w-0">
                            <div
                              className="text-xs font-medium truncate"
                              style={{ color: "var(--el-text-color-primary)" }}
                            >
                              {c.label}
                            </div>
                            {c.hint && (
                              <div className="text-[11px]" style={{ color: "var(--el-text-color-secondary)" }}>
                                {c.hint}
                              </div>
                            )}
                          </div>
                          <div
                            className="text-sm font-bold shrink-0"
                            style={{ color: getCardToneColor(c.tone) }}
                          >
                            {c.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Human-in-the-Loop Confirmation Action Card */}
                  {m.pendingAction && (
                    <div
                      className="mt-3 rounded-xl border p-3.5 space-y-3"
                      style={{
                        backgroundColor: "var(--el-fill-color-light)",
                        borderColor: "var(--el-color-primary-light-5)",
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--el-color-primary)" }}>
                          <ClipboardCheck className="w-4 h-4 shrink-0" />
                          <span>{m.pendingAction.title}</span>
                        </div>
                        <span
                          className="text-[11px] px-2 py-0.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: "var(--el-color-primary-light-9)",
                            color: "var(--el-color-primary)",
                          }}
                        >
                          需人工确认
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed" style={{ color: "var(--el-text-color-regular)" }}>
                        {m.pendingAction.summary}
                      </p>

                      <div
                        className="rounded-lg border divide-y text-xs overflow-hidden"
                        style={{
                          backgroundColor: "var(--el-bg-color)",
                          borderColor: "var(--el-border-color-light)",
                        }}
                      >
                        {m.pendingAction.items.map((item) => (
                          <div
                            key={item.skuCode}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                            style={{ borderColor: "var(--el-border-color-light)" }}
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate" style={{ color: "var(--el-text-color-primary)" }}>
                                {item.productName}
                              </div>
                              <div className="text-[11px]" style={{ color: "var(--el-text-color-secondary)" }}>
                                {item.supplierName} · 现存 {item.currentStock}/{item.safetyStock} · 预计 {item.expectedDate}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-semibold" style={{ color: "var(--el-text-color-primary)" }}>
                                +{item.quantity} {item.unit}
                              </div>
                              <div className="text-[11px]" style={{ color: "var(--el-color-primary)" }}>
                                {formatCny(item.estimatedAmount)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {actionRecord?.status === "confirmed" ? (
                        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 space-y-1.5 text-xs">
                          <div className="flex items-center gap-1.5 font-semibold text-emerald-500">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{actionRecord.message}</span>
                          </div>
                          {actionRecord.createdPoNos && actionRecord.createdPoNos.length > 0 && (
                            <div className="font-mono text-[11px] break-all" style={{ color: "var(--el-text-color-regular)" }}>
                              单号：{actionRecord.createdPoNos.join("、")}
                            </div>
                          )}
                          <Link
                            href="/admin/procurement"
                            onClick={onClose}
                            className="inline-flex items-center gap-1 text-[#409eff] hover:underline font-medium"
                          >
                            前往采购订单页查看
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {actionRecord?.status === "error" && (
                            <div className="flex items-start gap-1.5 text-xs text-rose-500">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{actionRecord.message}</span>
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={Boolean(submittingActionId)}
                            onClick={() => handleConfirmPurchaseAction(m.pendingAction!)}
                            className="w-full py-2 px-3 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                          >
                            {isSubmittingThis ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>正在写入采购订单...</span>
                              </>
                            ) : (
                              <>
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                <span>
                                  确认创建采购单（{m.pendingAction.items.length} 笔 ·{" "}
                                  {formatCny(m.pendingAction.totalAmount)}）
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-center gap-2 text-xs pl-2" style={{ color: "var(--el-text-color-secondary)" }}>
              <Sparkles className="w-4 h-4 text-[#409eff] animate-pulse" />
              正在实时检索数据库并生成分析...
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Context-Aware Quick Prompts */}
        <div
          className="px-4 py-2.5 border-t flex flex-wrap gap-1.5"
          style={{
            backgroundColor: "var(--el-bg-color)",
            borderColor: "var(--el-border-color-light)",
          }}
        >
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => sendQuestion(prompt)}
              className="text-xs px-2.5 py-1 rounded-full transition hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: "var(--el-fill-color-light)",
                color: "var(--el-text-color-regular)",
              }}
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-3 border-t flex items-center gap-2"
          style={{
            backgroundColor: "var(--el-bg-color)",
            borderColor: "var(--el-border-color-light)",
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="问我销量、库存、退款、财务，或让我生成采购补货单..."
            className="flex-1 px-3.5 py-2 text-sm rounded-lg border focus:outline-none focus:border-[#409eff]"
            style={{
              backgroundColor: "var(--el-fill-color-light)",
              borderColor: "var(--el-border-color-light)",
              color: "var(--el-text-color-primary)",
            }}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="发送消息"
            className="px-3.5 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1d4ed8] disabled:opacity-50 text-white text-sm font-medium flex items-center gap-1"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
