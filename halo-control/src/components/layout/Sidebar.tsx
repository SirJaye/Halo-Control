const navItems = ["Dashboard", "Devices", "Logs", "Settings"];

export default function Sidebar() {
	return (
		<aside className="sidebar" aria-label="Primary navigation">
			<p className="brand">HALO Control</p>

			<nav>
				{navItems.map((item, index) => (
					<button
						key={item}
						type="button"
						className={`nav-item${index === 0 ? " active" : ""}`}
					>
						{item}
					</button>
				))}
			</nav>
		</aside>
	);
}
