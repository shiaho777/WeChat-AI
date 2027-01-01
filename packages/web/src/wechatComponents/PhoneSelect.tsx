import { DownOutlined } from "@ant-design/icons";
import { Select, type SelectProps } from "antd";
import { twJoin } from "tailwind-merge";

export default function PhoneSelect<Value extends string | number>({
	className,
	...props
}: SelectProps<Value>) {
	return (
		<Select<Value>
			getPopupContainer={(trigger: HTMLElement) =>
				trigger.closest<HTMLElement>(".ant-modal-wrap, .ant-drawer-content, #screen") ?? document.body
			}
			{...props}
			variant="filled"
			className={twJoin("min-w-0 max-w-full align-middle", className)}
			popupClassName="phone-select-popup"
			listHeight={288}
			optionFilterProp="label"
			suffixIcon={<DownOutlined aria-hidden="true" />}
			virtual={(props.options?.length ?? 0) > 150}
		/>
	);
}
