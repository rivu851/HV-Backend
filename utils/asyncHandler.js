export default function asyncHandler(handler) {
  return async (req, res, next) => handler(req, res, next);
}
