export function RoomBackground({ first = false }: { first?: boolean }) {
  return (
    <picture>
      <source media="(orientation: portrait)" srcSet="/images/room-phone.webp" />
      <img
        src="/images/room-desktop.webp"
        alt=""
        fetchPriority={first ? 'high' : undefined}
        className="absolute inset-0 w-full h-full object-cover"
      />
    </picture>
  )
}
