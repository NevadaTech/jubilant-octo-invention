"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { getContainer } from "@/config/di/container";
import { getApiErrorMessage } from "@/shared/presentation/utils/get-api-error-message";
import { TokenService } from "@/modules/authentication/infrastructure/services/token.service";
import { UserMapper } from "@/modules/authentication/infrastructure/mappers/user.mapper";
import { useAuthStore } from "@/modules/authentication/presentation/store/auth.store";

const settingsRepository = getContainer().settingsRepository;

/**
 * Enables/disables multi-company for the organization and, on success,
 * updates the stored user's orgSettings and the auth store so every
 * multi-company gate (useOrgSettings) reflects it without a re-login.
 */
export function useToggleMultiCompany() {
  const t = useTranslations("settings");
  const tErrors = useTranslations("apiErrors");

  return useMutation({
    mutationFn: (enabled: boolean) =>
      settingsRepository.toggleMultiCompany(enabled),
    onSuccess: (_data, enabled) => {
      const storedUser = TokenService.getUser();
      if (storedUser) {
        const updatedUser = {
          ...storedUser,
          orgSettings: {
            ...storedUser.orgSettings,
            multiCompanyEnabled: enabled,
          },
        };
        TokenService.setUser(updatedUser);
        useAuthStore.setState({ user: UserMapper.toDomain(updatedUser) });
      }

      toast.success(
        t(
          enabled
            ? "multiCompany.enabledToast"
            : "multiCompany.disabledToast",
        ),
      );
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, tErrors));
    },
  });
}
