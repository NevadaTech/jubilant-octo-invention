import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

const mockBrands = [
  { id: "b-1", name: "Samsung" },
  { id: "b-2", name: "LG" },
];

let mockIsLoading = false;
let mockBrandDetail: { id: string; name: string } | undefined;
const useBrandsSpy = vi.fn();
const useBrandSpy = vi.fn();

vi.mock("@/shared/presentation/hooks", () => ({
  useDebounce: <T,>(value: T) => value,
}));

vi.mock("@/modules/brands/presentation/hooks/use-brands", () => ({
  useBrands: (filters: unknown) => {
    useBrandsSpy(filters);
    return { data: { data: mockBrands }, isLoading: mockIsLoading };
  },
  useBrand: (id: string) => {
    useBrandSpy(id);
    return { data: id ? mockBrandDetail : undefined };
  },
}));

import { BrandSelector } from "@/modules/brands/presentation/components/brand-selector";

describe("BrandSelector", () => {
  const defaultProps = {
    onChange: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsLoading = false;
    mockBrandDetail = undefined;
  });

  it("Given: brands data When: rendering Then: should render select trigger", () => {
    render(<BrandSelector {...defaultProps} />);

    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("Given: loading state When: rendering Then: should disable the select", () => {
    mockIsLoading = true;

    render(<BrandSelector {...defaultProps} />);

    expect(screen.getByRole("combobox")).toBeDisabled();
  });

  it("Given: disabled prop When: rendering Then: should disable the select", () => {
    render(<BrandSelector {...defaultProps} disabled />);

    expect(screen.getByRole("combobox")).toBeDisabled();
  });

  it("Given: custom placeholder When: rendering Then: should show placeholder", () => {
    render(<BrandSelector {...defaultProps} placeholder="Pick a brand" />);

    expect(screen.getByText("Pick a brand")).toBeInTheDocument();
  });

  it("Given: no placeholder When: rendering Then: should show default placeholder key", () => {
    render(<BrandSelector {...defaultProps} />);

    expect(screen.getByText("selector.placeholder")).toBeInTheDocument();
  });

  it("Given: value prop When: rendering Then: should not be disabled by value alone", () => {
    render(<BrandSelector {...defaultProps} value="b-1" />);

    expect(screen.getByRole("combobox")).not.toBeDisabled();
  });

  it("Given: allowClear true When: rendering Then: should render successfully", () => {
    render(<BrandSelector {...defaultProps} allowClear />);

    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("Given: an open selector When: typing Then: brands are searched on the server, not only within the first 100", () => {
    render(<BrandSelector {...defaultProps} />);
    fireEvent.click(screen.getByRole("combobox"));

    fireEvent.change(screen.getByPlaceholderText("selector.search"), {
      target: { value: "Zeu" },
    });

    expect(useBrandsSpy).toHaveBeenLastCalledWith({
      isActive: true,
      limit: 100,
      search: "Zeu",
    });
  });

  it("Given: no search text When: rendering Then: it requests active brands without a search term", () => {
    render(<BrandSelector {...defaultProps} />);

    expect(useBrandsSpy).toHaveBeenLastCalledWith({
      isActive: true,
      limit: 100,
      search: undefined,
    });
  });

  it("Given: an open selector When: clicking a brand Then: onChange receives its id", () => {
    render(<BrandSelector {...defaultProps} />);
    fireEvent.click(screen.getByRole("combobox"));

    fireEvent.click(screen.getByText("LG"));

    expect(defaultProps.onChange).toHaveBeenCalledWith("b-2");
  });

  it("Given: allowClear When: choosing the 'all' option Then: onChange receives undefined", () => {
    render(<BrandSelector {...defaultProps} allowClear value="b-1" />);
    fireEvent.click(screen.getByRole("combobox"));

    fireEvent.click(screen.getByText("selector.all"));

    expect(defaultProps.onChange).toHaveBeenCalledWith(undefined);
  });

  it("Given: a selected brand outside the loaded page When: rendering Then: the trigger shows its name", () => {
    mockBrandDetail = { id: "b-999", name: "Zeus" };

    render(<BrandSelector {...defaultProps} value="b-999" />);

    expect(useBrandSpy).toHaveBeenLastCalledWith("b-999");
    expect(screen.getByRole("combobox")).toHaveTextContent("Zeus");
  });

  it("Given: a selected brand in the loaded page When: rendering Then: no extra detail request is made", () => {
    render(<BrandSelector {...defaultProps} value="b-1" />);

    expect(useBrandSpy).toHaveBeenLastCalledWith("");
    expect(screen.getByRole("combobox")).toHaveTextContent("Samsung");
  });
});
