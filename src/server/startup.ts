export async function runServerStartup(): Promise<void> {
	const { initializeModelCatalog } = await import("./remote-model-catalog.ts");
	initializeModelCatalog();
}
