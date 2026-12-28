import { Actions } from "./localActions";
export const api = Actions;
export type ApiResponse<T, K extends keyof T> = Awaited<ReturnType<T[K]>>;
export type ApiRequest<T, K extends keyof T> = Parameters<T[K]>[0];
