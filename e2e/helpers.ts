import { readFileSync } from "node:fs";
import type { Download, Page } from "@playwright/test";

export async function openView(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name }).click();
}

export async function readDownload(download: Download): Promise<string> {
  const path = await download.path();
  return readFileSync(path, "utf8");
}

export const RECEIPT = `From: Orchard Gym <billing@orchardgym.example>
Subject: Receipt from Orchard Gym
Date: Mon, 2 Jun 2025 09:00:00 +0800

Membership fee (monthly)    S$ 62.00
GST included                S$ 5.12
Total paid                  S$ 62.00

Next payment date: 2 July 2025`;
