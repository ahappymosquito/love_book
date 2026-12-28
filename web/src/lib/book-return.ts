// 手账详情往返用的内存书签，仅属于当前路由和账号，不写入 URL 或浏览器存储。
import { createContext, type RefObject } from "react";

export interface BookReturn {
  owner: number;
  month: string;
  page: number;
  eventId?: number;
}

export const BookReturnContext = createContext<RefObject<BookReturn | null> | null>(null);
