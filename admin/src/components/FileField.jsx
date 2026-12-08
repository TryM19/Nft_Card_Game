import { useEffect, useMemo } from 'react';

/** 选文件 + 预览。kind 为 image 时显示缩略图，audio 时显示播放器 */
const FileField = ({ file, onChange, kind = 'image', label = '选择图片' }) => {
  // 给选中的文件生成一个本地预览地址
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  // 换文件或组件卸载时释放旧的预览地址，避免内存泄漏
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <label className="btn-ghost cursor-pointer">
        {label}
        <input
          type="file"
          className="hidden"
          accept={
            kind === 'audio'
              ? 'audio/mpeg,audio/wav,audio/ogg'
              : 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'
          }
          onChange={(e) => {
            onChange(e.target.files?.[0] ?? null);
            e.target.value = ''; // 允许重复选同一个文件
          }}
        />
      </label>
      {file && (
        <span className="text-xs text-siteWhite max-w-[12rem] truncate" title={file.name}>
          {file.name}（{Math.ceil(file.size / 1024)} KB）
        </span>
      )}
      {preview && kind === 'image' && <img src={preview} alt="预览" className="h-12 w-12 object-cover rounded" />}
      {preview && kind === 'audio' && <audio src={preview} controls className="h-8" />}
    </div>
  );
};

export default FileField;
