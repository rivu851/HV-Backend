export async function paginate(
  model,
  filter,
  { page, limit },
  sort = { _id: -1 },
) {
  const [items, total] = await Promise.all([
    model
      .find(filter)
      .select('-__v')
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    model.countDocuments(filter),
  ]);
  return {
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}
