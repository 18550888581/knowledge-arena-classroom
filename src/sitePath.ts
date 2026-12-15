export function sitePath(localPath: string) {
  return `${import.meta.env.BASE_URL}${localPath.replace(/^\//, '')}`;
}
