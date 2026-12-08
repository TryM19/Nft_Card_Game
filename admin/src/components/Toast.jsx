import { useEffect } from 'react';

/** 右上角提示，4 秒后自动消失 */
const Toast = ({ toast, onClose }) => {
  // 有新提示时开始计时，4 秒后关闭；提示变了就重新计时
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [toast, onClose]);

  if (!toast) return null;

  return (
    <div
      role="status"
      className={`fixed top-4 right-4 z-50 max-w-sm px-4 py-3 rounded-lg shadow-lg text-sm font-semibold ${
        toast.type === 'error' ? 'bg-red-600' : 'bg-emerald-600'
      }`}
    >
      {toast.message}
    </div>
  );
};

export default Toast;
