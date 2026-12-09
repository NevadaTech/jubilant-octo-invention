import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  waitFor,
  act,
  fireEvent,
} from "@testing-library/react";
import { createQueryWrapper } from "@tests/utils/create-query-wrapper";

// S9 — admin-only multi-company switch with confirmation.
// Uses the real auth store, useOrgSettings and TokenService (localStorage) so
// the assertions observe what the rest of the app reads.

const mockToggleMultiCompany = vi.fn();

vi.mock("@/config/di/container", () => ({
  getContainer: () => ({
    authRepository: {},
    settingsRepository: {
      toggleMultiCompany: (...args: unknown[]) =>
        mockToggleMultiCompany(...args),
    },
  }),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "sonner";
import { MultiCompanyToggle } from "@/modules/settings/presentation/components/multi-company-toggle";
import { useAuthStore } from "@/modules/authentication/presentation/store/auth.store";
import { UserMapper } from "@/modules/authentication/infrastructure/mappers/user.mapper";
import {
  TokenService,
  type StoredUser,
} from "@/modules/authentication/infrastructure/services/token.service";
import { useOrgSettings } from "@/shared/presentation/hooks/use-org-settings";

function seedUser(roles: string[], multiCompanyEnabled: boolean): StoredUser {
  const stored: StoredUser = {
    id: "u-1",
    email: "admin@example.com",
    username: "admin",
    firstName: "Ada",
    lastName: "Admin",
    roles,
    permissions: ["SETTINGS:MANAGE"],
    orgSettings: { multiCompanyEnabled, integrationsEnabled: true },
    orgId: "org-1",
  };
  TokenService.setUser(stored);
  useAuthStore.setState({
    user: UserMapper.toDomain(stored),
    isAuthenticated: true,
  });
  return stored;
}

function GateProbe() {
  const { multiCompanyEnabled } = useOrgSettings();
  return (
    <span data-testid="gate">
      {multiCompanyEnabled ? "gate-on" : "gate-off"}
    </span>
  );
}

function renderToggle() {
  const { Wrapper } = createQueryWrapper();
  return render(
    <Wrapper>
      <MultiCompanyToggle />
      <GateProbe />
    </Wrapper>,
  );
}

function getSwitch() {
  return screen.getByRole("switch", { name: "multiCompany.switchLabel" });
}

describe("MultiCompanyToggle — admin switch (S9)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    useAuthStore.setState({ user: null, isAuthenticated: false });
    localStorage.clear();
  });

  it("Given an ADMIN with multi-company disabled, When rendering, Then it shows an unchecked switch and no read-only badge", () => {
    seedUser(["ADMIN"], false);
    renderToggle();

    expect(getSwitch()).not.toBeChecked();
    expect(getSwitch()).toBeEnabled();
    expect(screen.queryByText("multiCompany.disabled")).not.toBeInTheDocument();
  });

  it("Given a SYSTEM_ADMIN with multi-company enabled, When rendering, Then the switch is checked", () => {
    seedUser(["SYSTEM_ADMIN"], true);
    renderToggle();

    expect(getSwitch()).toBeChecked();
  });

  it("Given a non-admin role, When rendering, Then it shows the read-only badge and no switch", () => {
    seedUser(["WAREHOUSE_OPERATOR"], true);
    renderToggle();

    expect(screen.getByText("multiCompany.enabled")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("Given an ADMIN, When changing the switch, Then a confirmation dialog explains the effect and nothing is called yet", async () => {
    seedUser(["ADMIN"], false);
    renderToggle();

    fireEvent.click(getSwitch());

    expect(
      screen.getByText("multiCompany.confirmEnableTitle"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("multiCompany.confirmEnableDescription"),
    ).toBeInTheDocument();
    expect(mockToggleMultiCompany).not.toHaveBeenCalled();
    expect(getSwitch()).not.toBeChecked();
  });

  it("Given the confirmation dialog, When cancelling, Then the switch keeps its value and the API is not called", async () => {
    seedUser(["ADMIN"], true);
    renderToggle();

    fireEvent.click(getSwitch());
    expect(
      screen.getByText("multiCompany.confirmDisableTitle"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "cancel" }));

    expect(
      screen.queryByText("multiCompany.confirmDisableTitle"),
    ).not.toBeInTheDocument();
    expect(mockToggleMultiCompany).not.toHaveBeenCalled();
    expect(getSwitch()).toBeChecked();
    expect(screen.getByTestId("gate")).toHaveTextContent("gate-on");
  });

  it("Given an ADMIN confirms enabling, When the request is pending, Then the switch is disabled; When it succeeds, Then stored user, gate and switch show enabled and a success toast appears", async () => {
    seedUser(["ADMIN"], false);
    let resolve!: () => void;
    mockToggleMultiCompany.mockReturnValueOnce(
      new Promise<void>((r) => {
        resolve = r;
      }),
    );
    renderToggle();

    fireEvent.click(getSwitch());
    fireEvent.click(
      screen.getByRole("button", { name: "multiCompany.confirm" }),
    );

    await waitFor(() =>
      expect(mockToggleMultiCompany).toHaveBeenCalledWith(true),
    );
    await waitFor(() => expect(getSwitch()).toBeDisabled());

    await act(async () => {
      resolve();
    });

    await waitFor(() => expect(getSwitch()).toBeEnabled());
    expect(getSwitch()).toBeChecked();
    expect(screen.getByTestId("gate")).toHaveTextContent("gate-on");
    expect(TokenService.getUser()?.orgSettings).toEqual({
      multiCompanyEnabled: true,
      integrationsEnabled: true,
    });
    expect(TokenService.getUser()?.orgId).toBe("org-1");
    expect(toast.success).toHaveBeenCalledWith("multiCompany.enabledToast");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("Given an ADMIN confirms disabling, When it succeeds, Then the gate turns off and the disabled toast appears", async () => {
    seedUser(["ADMIN"], true);
    mockToggleMultiCompany.mockResolvedValueOnce(undefined);
    renderToggle();

    fireEvent.click(getSwitch());
    fireEvent.click(
      screen.getByRole("button", { name: "multiCompany.confirm" }),
    );

    await waitFor(() =>
      expect(mockToggleMultiCompany).toHaveBeenCalledWith(false),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("multiCompany.disabledToast"),
    );
    expect(getSwitch()).not.toBeChecked();
    expect(screen.getByTestId("gate")).toHaveTextContent("gate-off");
    expect(TokenService.getUser()?.orgSettings?.multiCompanyEnabled).toBe(
      false,
    );
  });

  it("Given an ADMIN confirms enabling, When the request fails, Then the switch returns to its previous value, settings are unchanged and an error toast appears", async () => {
    seedUser(["ADMIN"], false);
    mockToggleMultiCompany.mockRejectedValueOnce(new Error("boom"));
    renderToggle();

    fireEvent.click(getSwitch());
    fireEvent.click(
      screen.getByRole("button", { name: "multiCompany.confirm" }),
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getSwitch()).toBeEnabled());
    expect(getSwitch()).not.toBeChecked();
    expect(screen.getByTestId("gate")).toHaveTextContent("gate-off");
    expect(TokenService.getUser()?.orgSettings?.multiCompanyEnabled).toBe(
      false,
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});
