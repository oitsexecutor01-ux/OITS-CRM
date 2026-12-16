// Only use for standalone reads. Never replay mutations or transaction steps.
export async function retryDatabaseRead<T>(read: () => PromiseLike<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const failure = error as { code?: string; errorCode?: string; message?: string } | null;
    const code = failure?.errorCode ?? failure?.code;
    const transient = code ? ["P1001", "P1002", "P1017", "P2024"].includes(code)
      : failure?.message?.includes("Can't reach database server");
    if (!transient) throw error;
    await new Promise(resolve => setTimeout(resolve, 250 + Math.random() * 250));
    return await read();
  }
}
