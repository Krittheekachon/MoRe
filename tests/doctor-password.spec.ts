import { expect, test } from "@playwright/test";

test("doctor shared account can reach password settings across screen sizes", async ({ page }) => {
  const login = process.env.DOCTOR_LOGIN;
  const password = process.env.DOCTOR_PASSWORD;
  test.skip(!login || !password, "Set DOCTOR_LOGIN and DOCTOR_PASSWORD for the local staff account");

  await page.goto("/doctor/login");
  await page.locator('input[name="login-name"]').fill(login!);
  await page.locator('input[name="password"]').fill(password!);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/doctor(?:\?.*)?$/);

  for (const [width, height] of [[390, 844], [820, 1180], [1440, 1000]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/doctor/change-password");
    await expect(page.getByRole("heading", { name: "เปลี่ยนรหัสผ่าน" })).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(3);
    await expect(page.getByText("บัญชีนี้ใช้ร่วมกันในทีม", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

    if (width <= 1023) {
      await page.locator(".mobile-menu").click();
      await expect(page.locator('.mobile-nav-link[href="/doctor/change-password"]')).toBeVisible();
    } else {
      await expect(page.locator('.topbar-nav-link[href="/doctor/change-password"]')).toBeVisible();
    }
  }
});
