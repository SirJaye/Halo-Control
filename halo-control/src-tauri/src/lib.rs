use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::System;

const SAMPLE_INTERVAL_MS: u64 = 5_000;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HostMetricReading {
    id: String,
    sensor_id: String,
    title: String,
    value: Option<f64>,
    unit: Option<String>,
    hint: String,
    status: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TelemetrySensor {
    id: String,
    label: String,
    category: String,
    unit: Option<String>,
    priority: u8,
    reliability_score: f64,
    source: String,
    provider: String,
    supported: bool,
    note: String,
    sampling_rate_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TelemetryCapability {
    key: String,
    supported: bool,
    provider: String,
    source: String,
    note: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DataConfidence {
    score: f64,
    label: String,
    source_label: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HostMetricsSnapshot {
    metrics: Vec<HostMetricReading>,
    sensors: Vec<TelemetrySensor>,
    capabilities: Vec<TelemetryCapability>,
    data_confidence: DataConfidence,
    sampling_rate_ms: u64,
    collected_at: i64,
    host_label: String,
    source: String,
}

#[derive(Default, Clone, Copy)]
struct NvidiaTelemetry {
    utilization_pct: Option<f64>,
    memory_used_mb: Option<f64>,
    memory_total_mb: Option<f64>,
    temperature_c: Option<f64>,
    power_draw_w: Option<f64>,
    fan_speed_pct: Option<f64>,
}

#[derive(Default, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct OpenHardwareMonitorTelemetry {
    gpu_temp: Option<f64>,
    gpu_fan: Option<f64>,
    disk_temp: Option<f64>,
    motherboard_temp: Option<f64>,
}

#[derive(Default, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct WindowsPerfTelemetry {
    disk_read_bytes_per_sec: Option<f64>,
    disk_write_bytes_per_sec: Option<f64>,
    network_receive_bytes_per_sec: Option<f64>,
    network_transmit_bytes_per_sec: Option<f64>,
}

fn push_metric(
    metrics: &mut Vec<HostMetricReading>,
    sensor_id: &str,
    title: &str,
    value: Option<f64>,
    unit: Option<&str>,
    hint: String,
    status: &str,
) {
    metrics.push(HostMetricReading {
        id: sensor_id.to_string(),
        sensor_id: sensor_id.to_string(),
        title: title.to_string(),
        value,
        unit: unit.map(str::to_string),
        hint,
        status: status.to_string(),
    });
}

#[allow(clippy::too_many_arguments)]
fn push_sensor(
    sensors: &mut Vec<TelemetrySensor>,
    id: &str,
    label: &str,
    category: &str,
    unit: Option<&str>,
    priority: u8,
    reliability_score: f64,
    source: &str,
    provider: &str,
    supported: bool,
    note: &str,
) {
    sensors.push(TelemetrySensor {
        id: id.to_string(),
        label: label.to_string(),
        category: category.to_string(),
        unit: unit.map(str::to_string),
        priority,
        reliability_score,
        source: source.to_string(),
        provider: provider.to_string(),
        supported,
        note: note.to_string(),
        sampling_rate_ms: SAMPLE_INTERVAL_MS,
    });
}

fn capability(
    key: &str,
    supported: bool,
    provider: &str,
    source: &str,
    note: &str,
) -> TelemetryCapability {
    TelemetryCapability {
        key: key.to_string(),
        supported,
        provider: provider.to_string(),
        source: source.to_string(),
        note: note.to_string(),
    }
}

fn parse_optional_f64(value: &str) -> Option<f64> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("n/a")
        || trimmed.eq_ignore_ascii_case("[not supported]")
    {
        return None;
    }

    trimmed.parse::<f64>().ok()
}

fn command_stdout(command: &mut Command) -> Option<String> {
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }

    String::from_utf8(output.stdout).ok()
}

fn query_nvidia_smi() -> Option<NvidiaTelemetry> {
    let stdout = command_stdout(Command::new("nvidia-smi").args([
        "--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,fan.speed",
        "--format=csv,noheader,nounits",
    ]))?;

    let first_line = stdout.lines().find(|line| !line.trim().is_empty())?.trim();
    let parts: Vec<&str> = first_line.split(',').map(str::trim).collect();
    if parts.len() < 6 {
        return None;
    }

    let reading = NvidiaTelemetry {
        utilization_pct: parse_optional_f64(parts[0]),
        memory_used_mb: parse_optional_f64(parts[1]),
        memory_total_mb: parse_optional_f64(parts[2]),
        temperature_c: parse_optional_f64(parts[3]),
        power_draw_w: parse_optional_f64(parts[4]),
        fan_speed_pct: parse_optional_f64(parts[5]),
    };

    if [
        reading.utilization_pct,
        reading.memory_used_mb,
        reading.memory_total_mb,
        reading.temperature_c,
        reading.power_draw_w,
        reading.fan_speed_pct,
    ]
    .iter()
    .all(|value| value.is_none())
    {
        return None;
    }

    Some(reading)
}

#[cfg(target_os = "windows")]
fn query_openhardwaremonitor() -> Option<OpenHardwareMonitorTelemetry> {
    let script = r#"
$ErrorActionPreference = 'Stop'
$sensors = Get-WmiObject -Namespace root\OpenHardwareMonitor -Class Sensor
$result = [PSCustomObject]@{
  gpuTemp = ($sensors |
    Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'GPU' } |
    Sort-Object Value -Descending |
    Select-Object -First 1 -ExpandProperty Value)
  gpuFan = ($sensors |
    Where-Object { $_.SensorType -eq 'Fan' -and $_.Name -match 'GPU' } |
    Sort-Object Value -Descending |
    Select-Object -First 1 -ExpandProperty Value)
  diskTemp = ($sensors |
    Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'Drive|Disk|SSD|HDD|NVMe' } |
    Sort-Object Value -Descending |
    Select-Object -First 1 -ExpandProperty Value)
  motherboardTemp = ($sensors |
    Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'Mainboard|Motherboard|System|Chipset' } |
    Sort-Object Value -Descending |
    Select-Object -First 1 -ExpandProperty Value)
}
$result | ConvertTo-Json -Compress
"#;

    let stdout = command_stdout(Command::new("powershell").args([
        "-NoProfile",
        "-Command",
        script,
    ]))?;

    serde_json::from_str::<OpenHardwareMonitorTelemetry>(stdout.trim()).ok()
}

#[cfg(not(target_os = "windows"))]
fn query_openhardwaremonitor() -> Option<OpenHardwareMonitorTelemetry> {
    None
}

#[cfg(target_os = "windows")]
fn query_windows_perf_counters() -> Option<WindowsPerfTelemetry> {
    let script = r#"
$ErrorActionPreference = 'Stop'
$paths = @(
  '\PhysicalDisk(_Total)\Disk Read Bytes/sec',
  '\PhysicalDisk(_Total)\Disk Write Bytes/sec',
  '\Network Interface(*)\Bytes Received/sec',
  '\Network Interface(*)\Bytes Sent/sec'
)
$samples = (Get-Counter -Counter $paths -SampleInterval 1 -MaxSamples 1).CounterSamples
$result = [PSCustomObject]@{
  diskReadBytesPerSec = [double](($samples | Where-Object { $_.Path -like '*\\PhysicalDisk(_Total)\\Disk Read Bytes/sec' } | Measure-Object -Property CookedValue -Sum).Sum)
  diskWriteBytesPerSec = [double](($samples | Where-Object { $_.Path -like '*\\PhysicalDisk(_Total)\\Disk Write Bytes/sec' } | Measure-Object -Property CookedValue -Sum).Sum)
  networkReceiveBytesPerSec = [double](($samples | Where-Object { $_.Path -like '*\\Bytes Received/sec' } | Measure-Object -Property CookedValue -Sum).Sum)
  networkTransmitBytesPerSec = [double](($samples | Where-Object { $_.Path -like '*\\Bytes Sent/sec' } | Measure-Object -Property CookedValue -Sum).Sum)
}
$result | ConvertTo-Json -Compress
"#;

    let stdout = command_stdout(Command::new("powershell").args([
        "-NoProfile",
        "-Command",
        script,
    ]))?;

    serde_json::from_str::<WindowsPerfTelemetry>(stdout.trim()).ok()
}

#[cfg(not(target_os = "windows"))]
fn query_windows_perf_counters() -> Option<WindowsPerfTelemetry> {
    None
}

fn status_high_is_bad(value: Option<f64>, warn: f64, error: f64) -> &'static str {
    match value {
        Some(number) if number >= error => "error",
        Some(number) if number >= warn => "warn",
        Some(_) => "ok",
        None => "warn",
    }
}

fn status_if_present(value: Option<f64>) -> &'static str {
    if value.is_some() {
        "ok"
    } else {
        "warn"
    }
}

fn bytes_to_mb_per_sec(value: Option<f64>) -> Option<f64> {
    value.map(|bytes| bytes / (1024.0 * 1024.0))
}

fn build_data_confidence(
    sensors: &[TelemetrySensor],
    capabilities: &[TelemetryCapability],
) -> DataConfidence {
    let weighted_total: f64 = sensors
        .iter()
        .filter(|sensor| sensor.supported)
        .map(|sensor| f64::from(sensor.priority) * sensor.reliability_score)
        .sum();
    let weight_sum: f64 = sensors
        .iter()
        .filter(|sensor| sensor.supported)
        .map(|sensor| f64::from(sensor.priority))
        .sum();
    let sensor_score = if weight_sum > 0.0 {
        weighted_total / weight_sum
    } else {
        0.25
    };
    let capability_coverage = if capabilities.is_empty() {
        0.0
    } else {
        capabilities.iter().filter(|capability| capability.supported).count() as f64
            / capabilities.len() as f64
    };
    let score = (sensor_score * capability_coverage).clamp(0.0, 1.0);
    let label = if score >= 0.85 {
        "high"
    } else if score >= 0.6 {
        "medium"
    } else {
        "low"
    };

    DataConfidence {
        score,
        label: label.to_string(),
        source_label: "Native host telemetry".to_string(),
    }
}

fn validate_snapshot_contract(snapshot: &HostMetricsSnapshot) -> Result<(), String> {
    if snapshot.source != "tauri" {
        return Err("source must be tauri".to_string());
    }

    if snapshot.sampling_rate_ms == 0 {
        return Err("sampling_rate_ms must be > 0".to_string());
    }

    let capability_keys: Vec<&str> = snapshot
        .capabilities
        .iter()
        .map(|capability| capability.key.as_str())
        .collect();
    let capability_unique: HashSet<&str> = capability_keys.iter().copied().collect();
    if capability_unique.len() != capability_keys.len() {
        return Err("capability keys must be unique".to_string());
    }

    for required in ["cpu", "memory", "gpu", "disk", "network", "motherboard"] {
        if !capability_unique.contains(required) {
            return Err(format!("missing required capability: {required}"));
        }
    }

    let sensor_ids: Vec<&str> = snapshot.sensors.iter().map(|sensor| sensor.id.as_str()).collect();
    let sensor_unique: HashSet<&str> = sensor_ids.iter().copied().collect();
    if sensor_unique.len() != sensor_ids.len() {
        return Err("sensor ids must be unique".to_string());
    }

    let metric_ids: Vec<&str> = snapshot.metrics.iter().map(|metric| metric.id.as_str()).collect();
    let metric_unique: HashSet<&str> = metric_ids.iter().copied().collect();
    if metric_unique.len() != metric_ids.len() {
        return Err("metric ids must be unique".to_string());
    }

    for metric in &snapshot.metrics {
        if !sensor_unique.contains(metric.sensor_id.as_str()) {
            return Err(format!("metric references unknown sensor: {}", metric.sensor_id));
        }
    }

    for required in [
        "cpu-usage",
        "memory-used",
        "memory-load",
        "process-count",
        "uptime",
        "cpu-cores",
        "gpu-usage",
        "gpu-memory-used",
        "gpu-memory-load",
        "gpu-temperature",
        "gpu-power-draw",
        "fan-rpm",
        "disk-read-throughput",
        "disk-write-throughput",
        "disk-temperature",
        "network-receive-throughput",
        "network-transmit-throughput",
        "motherboard-temperature",
    ] {
        if !metric_unique.contains(required) {
            return Err(format!("missing required metric: {required}"));
        }
    }

    Ok(())
}

#[tauri::command]
fn get_host_snapshot() -> HostMetricsSnapshot {
    let mut system = System::new_all();
    system.refresh_all();

    let cpu_usage = f64::from(system.global_cpu_usage());
    let total_memory_mb = (system.total_memory() as f64) / (1024.0 * 1024.0);
    let used_memory_mb = (system.used_memory() as f64) / (1024.0 * 1024.0);
    let memory_pct = if total_memory_mb > 0.0 {
        (used_memory_mb / total_memory_mb) * 100.0
    } else {
        0.0
    };
    let process_count = system.processes().len() as f64;
    let uptime_seconds = System::uptime() as f64;
    let cpu_cores = system.cpus().len() as f64;

    let nvidia = query_nvidia_smi();
    let openhardwaremonitor = query_openhardwaremonitor();
    let perf_counters = query_windows_perf_counters();

    let gpu_utilization = nvidia.and_then(|reading| reading.utilization_pct);
    let gpu_memory_used = nvidia.and_then(|reading| reading.memory_used_mb);
    let gpu_memory_total = nvidia.and_then(|reading| reading.memory_total_mb);
    let gpu_memory_load = match (gpu_memory_used, gpu_memory_total) {
        (Some(used), Some(total)) if total > 0.0 => Some((used / total) * 100.0),
        _ => None,
    };
    let gpu_temperature = nvidia
        .and_then(|reading| reading.temperature_c)
        .or_else(|| openhardwaremonitor.and_then(|reading| reading.gpu_temp));
    let gpu_power_draw = nvidia.and_then(|reading| reading.power_draw_w);
    let fan_speed = nvidia
        .and_then(|reading| reading.fan_speed_pct)
        .or_else(|| openhardwaremonitor.and_then(|reading| reading.gpu_fan));
    let disk_temperature = openhardwaremonitor.and_then(|reading| reading.disk_temp);
    let motherboard_temperature = openhardwaremonitor.and_then(|reading| reading.motherboard_temp);
    let disk_read_mb_s = bytes_to_mb_per_sec(perf_counters.and_then(|reading| reading.disk_read_bytes_per_sec));
    let disk_write_mb_s = bytes_to_mb_per_sec(perf_counters.and_then(|reading| reading.disk_write_bytes_per_sec));
    let network_receive_mb_s =
        bytes_to_mb_per_sec(perf_counters.and_then(|reading| reading.network_receive_bytes_per_sec));
    let network_transmit_mb_s =
        bytes_to_mb_per_sec(perf_counters.and_then(|reading| reading.network_transmit_bytes_per_sec));

    let gpu_suite_supported = [
        gpu_utilization,
        gpu_memory_used,
        gpu_memory_total,
        gpu_temperature,
        gpu_power_draw,
        fan_speed,
    ]
    .iter()
    .any(|value| value.is_some());
    let disk_suite_supported = disk_read_mb_s.is_some() || disk_write_mb_s.is_some() || disk_temperature.is_some();
    let network_supported = network_receive_mb_s.is_some() || network_transmit_mb_s.is_some();
    let motherboard_supported = motherboard_temperature.is_some();

    let mut metrics = Vec::new();
    let mut sensors = Vec::new();
    let mut capabilities = Vec::new();

    push_sensor(
        &mut sensors,
        "cpu-usage",
        "CPU Usage",
        "cpu",
        Some("pct"),
        100,
        0.97,
        "native",
        "sysinfo",
        true,
        "Global CPU utilization from the host kernel",
    );
    push_metric(
        &mut metrics,
        "cpu-usage",
        "CPU Usage",
        Some(cpu_usage),
        Some("pct"),
        format!("{} logical cores", system.cpus().len()),
        status_high_is_bad(Some(cpu_usage), 65.0, 85.0),
    );

    push_sensor(
        &mut sensors,
        "memory-used",
        "Memory Used",
        "memory",
        Some("mb"),
        92,
        0.96,
        "native",
        "sysinfo",
        true,
        "Resident host memory currently in use",
    );
    push_metric(
        &mut metrics,
        "memory-used",
        "Memory Used",
        Some(used_memory_mb),
        Some("mb"),
        format!("of {:.1} MB total", total_memory_mb),
        status_high_is_bad(Some(memory_pct), 75.0, 90.0),
    );

    push_sensor(
        &mut sensors,
        "memory-load",
        "Memory Load",
        "memory",
        Some("pct"),
        88,
        0.93,
        "derived",
        "sysinfo",
        true,
        "Derived from used and total host memory",
    );
    push_metric(
        &mut metrics,
        "memory-load",
        "Memory Load",
        Some(memory_pct),
        Some("pct"),
        "Host RAM utilization".to_string(),
        status_high_is_bad(Some(memory_pct), 75.0, 90.0),
    );

    push_sensor(
        &mut sensors,
        "process-count",
        "Processes",
        "system",
        None,
        44,
        0.9,
        "native",
        "sysinfo",
        true,
        "Number of active host processes",
    );
    push_metric(
        &mut metrics,
        "process-count",
        "Processes",
        Some(process_count),
        None,
        "Active host processes".to_string(),
        "ok",
    );

    push_sensor(
        &mut sensors,
        "uptime",
        "System Uptime",
        "system",
        Some("s"),
        38,
        0.87,
        "derived",
        "sysinfo",
        true,
        "Derived from host boot time",
    );
    push_metric(
        &mut metrics,
        "uptime",
        "System Uptime",
        Some(uptime_seconds),
        Some("s"),
        "Since host boot".to_string(),
        "ok",
    );

    push_sensor(
        &mut sensors,
        "cpu-cores",
        "CPU Cores",
        "cpu",
        None,
        62,
        0.95,
        "native",
        "sysinfo",
        true,
        "Detected logical CPU cores",
    );
    push_metric(
        &mut metrics,
        "cpu-cores",
        "CPU Cores",
        Some(cpu_cores),
        None,
        "Detected logical cores".to_string(),
        if cpu_cores < 2.0 { "warn" } else { "ok" },
    );

    for (index, cpu) in system.cpus().iter().enumerate() {
        let sensor_id = format!("cpu-core-{}", index + 1);
        let label = format!("CPU Core {}", index + 1);
        let usage = f64::from(cpu.cpu_usage());

        push_sensor(
            &mut sensors,
            sensor_id.as_str(),
            label.as_str(),
            "cpu",
            Some("pct"),
            56,
            0.94,
            "native",
            "sysinfo",
            true,
            "Per-core utilization sampled from sysinfo",
        );
        push_metric(
            &mut metrics,
            sensor_id.as_str(),
            label.as_str(),
            Some(usage),
            Some("pct"),
            "Per-core CPU utilization".to_string(),
            status_high_is_bad(Some(usage), 70.0, 90.0),
        );
    }

    let gpu_provider = if nvidia.is_some() {
        "nvidia-smi"
    } else if openhardwaremonitor.is_some() {
        "openhardwaremonitor-wmi"
    } else {
        "none"
    };
    let gpu_fan_unit = if nvidia.and_then(|reading| reading.fan_speed_pct).is_some() {
        Some("pct")
    } else {
        Some("rpm")
    };

    push_sensor(
        &mut sensors,
        "gpu-usage",
        "GPU Usage",
        "gpu",
        Some("pct"),
        94,
        if nvidia.is_some() { 0.92 } else { 0.35 },
        "native",
        gpu_provider,
        gpu_utilization.is_some(),
        if nvidia.is_some() {
            "Vendor GPU utilization via nvidia-smi"
        } else {
            "GPU utilization requires a vendor API or sensor provider"
        },
    );
    push_metric(
        &mut metrics,
        "gpu-usage",
        "GPU Usage",
        gpu_utilization,
        Some("pct"),
        "Vendor GPU utilization".to_string(),
        status_high_is_bad(gpu_utilization, 80.0, 95.0),
    );

    push_sensor(
        &mut sensors,
        "gpu-memory-used",
        "GPU Memory Used",
        "gpu",
        Some("mb"),
        90,
        if nvidia.is_some() { 0.92 } else { 0.3 },
        "native",
        gpu_provider,
        gpu_memory_used.is_some(),
        if nvidia.is_some() {
            "Dedicated GPU memory usage via nvidia-smi"
        } else {
            "GPU memory usage unavailable without vendor telemetry"
        },
    );
    push_metric(
        &mut metrics,
        "gpu-memory-used",
        "GPU Memory Used",
        gpu_memory_used,
        Some("mb"),
        match gpu_memory_total {
            Some(total) => format!("of {:.1} MB total", total),
            None => "Vendor GPU memory telemetry unavailable".to_string(),
        },
        status_if_present(gpu_memory_used),
    );

    push_sensor(
        &mut sensors,
        "gpu-memory-load",
        "GPU Memory Load",
        "gpu",
        Some("pct"),
        86,
        if nvidia.is_some() { 0.9 } else { 0.28 },
        "derived",
        gpu_provider,
        gpu_memory_load.is_some(),
        "Derived from GPU memory used and total memory",
    );
    push_metric(
        &mut metrics,
        "gpu-memory-load",
        "GPU Memory Load",
        gpu_memory_load,
        Some("pct"),
        "Derived GPU memory saturation".to_string(),
        status_high_is_bad(gpu_memory_load, 80.0, 92.0),
    );

    push_sensor(
        &mut sensors,
        "gpu-temperature",
        "GPU Temp",
        "gpu",
        Some("c"),
        96,
        if nvidia.and_then(|reading| reading.temperature_c).is_some() {
            0.92
        } else if openhardwaremonitor.and_then(|reading| reading.gpu_temp).is_some() {
            0.78
        } else {
            0.25
        },
        "native",
        gpu_provider,
        gpu_temperature.is_some(),
        if gpu_temperature.is_some() {
            "GPU thermal telemetry detected"
        } else {
            "GPU thermal telemetry unavailable on this host"
        },
    );
    push_metric(
        &mut metrics,
        "gpu-temperature",
        "GPU Temp",
        gpu_temperature,
        Some("c"),
        "GPU thermal telemetry".to_string(),
        status_high_is_bad(gpu_temperature, 75.0, 85.0),
    );

    push_sensor(
        &mut sensors,
        "gpu-power-draw",
        "GPU Power",
        "gpu",
        Some("w"),
        84,
        if gpu_power_draw.is_some() { 0.9 } else { 0.2 },
        "native",
        gpu_provider,
        gpu_power_draw.is_some(),
        if gpu_power_draw.is_some() {
            "Live GPU board power draw"
        } else {
            "GPU power draw requires vendor telemetry"
        },
    );
    push_metric(
        &mut metrics,
        "gpu-power-draw",
        "GPU Power",
        gpu_power_draw,
        Some("w"),
        "Vendor power telemetry".to_string(),
        status_if_present(gpu_power_draw),
    );

    push_sensor(
        &mut sensors,
        "fan-rpm",
        "GPU Fan",
        "gpu",
        gpu_fan_unit,
        76,
        if nvidia.and_then(|reading| reading.fan_speed_pct).is_some() {
            0.88
        } else if openhardwaremonitor.and_then(|reading| reading.gpu_fan).is_some() {
            0.72
        } else {
            0.24
        },
        "native",
        gpu_provider,
        fan_speed.is_some(),
        if fan_speed.is_some() {
            "GPU fan telemetry detected"
        } else {
            "GPU fan telemetry unavailable"
        },
    );
    push_metric(
        &mut metrics,
        "fan-rpm",
        "GPU Fan",
        fan_speed,
        gpu_fan_unit,
        if nvidia.and_then(|reading| reading.fan_speed_pct).is_some() {
            "GPU fan duty cycle".to_string()
        } else {
            "GPU fan speed".to_string()
        },
        status_if_present(fan_speed),
    );

    let disk_provider = if perf_counters.is_some() {
        "windows-performance-counters"
    } else if openhardwaremonitor.is_some() {
        "openhardwaremonitor-wmi"
    } else {
        "none"
    };

    push_sensor(
        &mut sensors,
        "disk-read-throughput",
        "Disk Read",
        "disk",
        Some("mbps"),
        82,
        if disk_read_mb_s.is_some() { 0.83 } else { 0.24 },
        "native",
        disk_provider,
        disk_read_mb_s.is_some(),
        if disk_read_mb_s.is_some() {
            "Aggregate disk read throughput"
        } else {
            "Disk read throughput provider unavailable"
        },
    );
    push_metric(
        &mut metrics,
        "disk-read-throughput",
        "Disk Read",
        disk_read_mb_s,
        Some("mbps"),
        "PhysicalDisk(_Total) read throughput".to_string(),
        status_if_present(disk_read_mb_s),
    );

    push_sensor(
        &mut sensors,
        "disk-write-throughput",
        "Disk Write",
        "disk",
        Some("mbps"),
        82,
        if disk_write_mb_s.is_some() { 0.83 } else { 0.24 },
        "native",
        disk_provider,
        disk_write_mb_s.is_some(),
        if disk_write_mb_s.is_some() {
            "Aggregate disk write throughput"
        } else {
            "Disk write throughput provider unavailable"
        },
    );
    push_metric(
        &mut metrics,
        "disk-write-throughput",
        "Disk Write",
        disk_write_mb_s,
        Some("mbps"),
        "PhysicalDisk(_Total) write throughput".to_string(),
        status_if_present(disk_write_mb_s),
    );

    push_sensor(
        &mut sensors,
        "disk-temperature",
        "Disk Temp",
        "disk",
        Some("c"),
        72,
        if disk_temperature.is_some() { 0.74 } else { 0.18 },
        "native",
        if openhardwaremonitor.is_some() {
            "openhardwaremonitor-wmi"
        } else {
            "none"
        },
        disk_temperature.is_some(),
        if disk_temperature.is_some() {
            "Drive temperature from motherboard sensors"
        } else {
            "Disk temperature unavailable on this host"
        },
    );
    push_metric(
        &mut metrics,
        "disk-temperature",
        "Disk Temp",
        disk_temperature,
        Some("c"),
        "Drive thermal telemetry".to_string(),
        status_high_is_bad(disk_temperature, 55.0, 65.0),
    );

    push_sensor(
        &mut sensors,
        "network-receive-throughput",
        "Network Receive",
        "network",
        Some("mbps"),
        80,
        if network_receive_mb_s.is_some() { 0.84 } else { 0.22 },
        "native",
        if perf_counters.is_some() {
            "windows-performance-counters"
        } else {
            "none"
        },
        network_receive_mb_s.is_some(),
        if network_receive_mb_s.is_some() {
            "Aggregate network receive throughput"
        } else {
            "Network throughput provider unavailable"
        },
    );
    push_metric(
        &mut metrics,
        "network-receive-throughput",
        "Network Receive",
        network_receive_mb_s,
        Some("mbps"),
        "Bytes received per second across interfaces".to_string(),
        status_if_present(network_receive_mb_s),
    );

    push_sensor(
        &mut sensors,
        "network-transmit-throughput",
        "Network Transmit",
        "network",
        Some("mbps"),
        80,
        if network_transmit_mb_s.is_some() { 0.84 } else { 0.22 },
        "native",
        if perf_counters.is_some() {
            "windows-performance-counters"
        } else {
            "none"
        },
        network_transmit_mb_s.is_some(),
        if network_transmit_mb_s.is_some() {
            "Aggregate network transmit throughput"
        } else {
            "Network throughput provider unavailable"
        },
    );
    push_metric(
        &mut metrics,
        "network-transmit-throughput",
        "Network Transmit",
        network_transmit_mb_s,
        Some("mbps"),
        "Bytes sent per second across interfaces".to_string(),
        status_if_present(network_transmit_mb_s),
    );

    push_sensor(
        &mut sensors,
        "motherboard-temperature",
        "Motherboard Temp",
        "motherboard",
        Some("c"),
        68,
        if motherboard_temperature.is_some() { 0.76 } else { 0.18 },
        "native",
        if openhardwaremonitor.is_some() {
            "openhardwaremonitor-wmi"
        } else {
            "none"
        },
        motherboard_temperature.is_some(),
        if motherboard_temperature.is_some() {
            "Mainboard thermal telemetry via WMI"
        } else {
            "Motherboard thermal telemetry unavailable"
        },
    );
    push_metric(
        &mut metrics,
        "motherboard-temperature",
        "Motherboard Temp",
        motherboard_temperature,
        Some("c"),
        "Mainboard thermal telemetry".to_string(),
        status_high_is_bad(motherboard_temperature, 60.0, 75.0),
    );

    capabilities.push(capability(
        "cpu",
        true,
        "sysinfo",
        "native",
        "Global and per-core CPU telemetry available",
    ));
    capabilities.push(capability(
        "memory",
        true,
        "sysinfo",
        "native",
        "Host memory telemetry available",
    ));
    capabilities.push(capability(
        "gpu",
        gpu_suite_supported,
        gpu_provider,
        "native",
        if nvidia.is_some() {
            "Vendor GPU telemetry active via nvidia-smi"
        } else if openhardwaremonitor.is_some() {
            "Partial GPU telemetry active via OpenHardwareMonitor"
        } else {
            "GPU telemetry requires vendor APIs or OpenHardwareMonitor"
        },
    ));
    capabilities.push(capability(
        "disk",
        disk_suite_supported,
        disk_provider,
        "native",
        if disk_suite_supported {
            "Disk I/O and temperature sensors detected"
        } else {
            "Disk throughput or temperature providers unavailable"
        },
    ));
    capabilities.push(capability(
        "network",
        network_supported,
        if perf_counters.is_some() {
            "windows-performance-counters"
        } else {
            "none"
        },
        "native",
        if network_supported {
            "Network throughput telemetry detected"
        } else {
            "Network throughput provider unavailable"
        },
    ));
    capabilities.push(capability(
        "motherboard",
        motherboard_supported,
        if openhardwaremonitor.is_some() {
            "openhardwaremonitor-wmi"
        } else {
            "none"
        },
        "native",
        if motherboard_supported {
            "Motherboard thermal telemetry detected"
        } else {
            "Motherboard thermal telemetry unavailable"
        },
    ));

    let collected_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0);
    let data_confidence = build_data_confidence(&sensors, &capabilities);
    let snapshot = HostMetricsSnapshot {
        metrics,
        sensors,
        capabilities,
        data_confidence,
        sampling_rate_ms: SAMPLE_INTERVAL_MS,
        collected_at,
        host_label: System::host_name().unwrap_or_else(|| "Unknown Host".to_string()),
        source: "tauri".to_string(),
    };

    debug_assert!(
        validate_snapshot_contract(&snapshot).is_ok(),
        "Host metrics snapshot failed contract validation"
    );

    snapshot
}

#[derive(Serialize)]
struct GpuInfo {
    name: String,
    driver_version: String,
    adapter_ram_gb: String,
}

#[derive(Serialize)]
struct DiskInfo {
    model: String,
    interface_type: String,
    size_gb: String,
    serial_number: String,
}

#[derive(Serialize)]
struct MotherboardInfo {
    manufacturer: String,
    product: String,
    serial_number: String,
    version: String,
}

fn run_powershell(script: &str) -> Result<String, String> {
    let output = Command::new("powershell")
        .args(["-NoProfile", "-Command", script])
        .output()
        .map_err(|e| format!("Failed to run PowerShell: {e}"))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[tauri::command]
fn get_gpu_info() -> Result<Vec<GpuInfo>, String> {
    let script = r#"
Get-CimInstance Win32_VideoController |
Select-Object Name, DriverVersion, AdapterRAM |
ConvertTo-Json -Compress
"#;

    let raw = run_powershell(script)?;

    #[derive(serde::Deserialize)]
    struct RawGpu {
        #[serde(rename = "Name")]
        name: Option<String>,
        #[serde(rename = "DriverVersion")]
        driver_version: Option<String>,
        #[serde(rename = "AdapterRAM")]
        adapter_ram: Option<serde_json::Value>,
    }

    let parsed: Vec<RawGpu> = if raw.trim_start().starts_with('[') {
        serde_json::from_str(&raw).map_err(|e| format!("GPU parse error: {e}"))?
    } else if raw.is_empty() {
        vec![]
    } else {
        vec![serde_json::from_str(&raw).map_err(|e| format!("GPU parse error: {e}"))?]
    };

    let result = parsed
        .into_iter()
        .map(|gpu| {
            let ram_bytes = gpu
                .adapter_ram
                .and_then(|v| {
                    if v.is_number() {
                        v.as_u64()
                    } else if v.is_string() {
                        v.as_str().and_then(|s| s.parse::<u64>().ok())
                    } else {
                        None
                    }
                })
                .unwrap_or(0);

            let ram_gb = if ram_bytes > 0 {
                format!("{:.1}", ram_bytes as f64 / 1024.0 / 1024.0 / 1024.0)
            } else {
                "Unknown".to_string()
            };

            GpuInfo {
                name: gpu.name.unwrap_or_else(|| "Unknown".to_string()),
                driver_version: gpu.driver_version.unwrap_or_else(|| "Unknown".to_string()),
                adapter_ram_gb: ram_gb,
            }
        })
        .collect();

    Ok(result)
}

#[tauri::command]
fn get_disk_info() -> Result<Vec<DiskInfo>, String> {
    let script = r#"
Get-CimInstance Win32_DiskDrive |
Select-Object Model, InterfaceType, Size, SerialNumber |
ConvertTo-Json -Compress
"#;

    let raw = run_powershell(script)?;

    #[derive(serde::Deserialize)]
    struct RawDisk {
        #[serde(rename = "Model")]
        model: Option<String>,
        #[serde(rename = "InterfaceType")]
        interface_type: Option<String>,
        #[serde(rename = "Size")]
        size: Option<serde_json::Value>,
        #[serde(rename = "SerialNumber")]
        serial_number: Option<String>,
    }

    let parsed: Vec<RawDisk> = if raw.trim_start().starts_with('[') {
        serde_json::from_str(&raw).map_err(|e| format!("Disk parse error: {e}"))?
    } else if raw.is_empty() {
        vec![]
    } else {
        vec![serde_json::from_str(&raw).map_err(|e| format!("Disk parse error: {e}"))?]
    };

    let result = parsed
        .into_iter()
        .map(|disk| {
            let size_bytes = disk
                .size
                .and_then(|v| {
                    if v.is_number() {
                        v.as_u64()
                    } else if v.is_string() {
                        v.as_str().and_then(|s| s.parse::<u64>().ok())
                    } else {
                        None
                    }
                })
                .unwrap_or(0);

            let size_gb = if size_bytes > 0 {
                format!("{:.1}", size_bytes as f64 / 1024.0 / 1024.0 / 1024.0)
            } else {
                "Unknown".to_string()
            };

            DiskInfo {
                model: disk.model.unwrap_or_else(|| "Unknown".to_string()),
                interface_type: disk.interface_type.unwrap_or_else(|| "Unknown".to_string()),
                size_gb,
                serial_number: disk.serial_number.unwrap_or_else(|| "Unknown".to_string()),
            }
        })
        .collect();

    Ok(result)
}

#[tauri::command]
fn get_motherboard_info() -> Result<MotherboardInfo, String> {
    let script = r#"
Get-CimInstance Win32_BaseBoard |
Select-Object Manufacturer, Product, SerialNumber, Version |
ConvertTo-Json -Compress
"#;

    let raw = run_powershell(script)?;

    #[derive(serde::Deserialize)]
    struct RawBoard {
        #[serde(rename = "Manufacturer")]
        manufacturer: Option<String>,
        #[serde(rename = "Product")]
        product: Option<String>,
        #[serde(rename = "SerialNumber")]
        serial_number: Option<String>,
        #[serde(rename = "Version")]
        version: Option<String>,
    }

    let board: RawBoard =
        serde_json::from_str(&raw).map_err(|e| format!("Motherboard parse error: {e}"))?;

    Ok(MotherboardInfo {
        manufacturer: board.manufacturer.unwrap_or_else(|| "Unknown".to_string()),
        product: board.product.unwrap_or_else(|| "Unknown".to_string()),
        serial_number: board.serial_number.unwrap_or_else(|| "Unknown".to_string()),
        version: board.version.unwrap_or_else(|| "Unknown".to_string()),
    })
}

#[derive(Serialize)]
struct SystemMetrics {
    gpu: Vec<GpuInfo>,
    disks: Vec<DiskInfo>,
    motherboard: MotherboardInfo,
}

#[tauri::command]
fn get_system_metrics() -> Result<SystemMetrics, String> {
    Ok(SystemMetrics {
        gpu: get_gpu_info()?,
        disks: get_disk_info()?,
        motherboard: get_motherboard_info()?,
    })
}

#[derive(Serialize)]
struct Capabilities {
    gpu: bool,
    disk: bool,
    motherboard: bool,
}

#[tauri::command]
fn get_capabilities() -> Capabilities {
    Capabilities {
        gpu: true,
        disk: true,
        motherboard: true,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_host_snapshot,
            get_gpu_info,
            get_disk_info,
            get_motherboard_info,
            get_system_metrics,
            get_capabilities
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_snapshot() -> HostMetricsSnapshot {
        let sensor_specs = vec![
            ("cpu-usage", "CPU Usage", "cpu", Some("pct"), 100, 0.97),
            ("memory-used", "Memory Used", "memory", Some("mb"), 92, 0.96),
            ("memory-load", "Memory Load", "memory", Some("pct"), 88, 0.93),
            ("process-count", "Processes", "system", None, 44, 0.90),
            ("uptime", "System Uptime", "system", Some("s"), 38, 0.87),
            ("cpu-cores", "CPU Cores", "cpu", None, 62, 0.95),
            ("gpu-usage", "GPU Usage", "gpu", Some("pct"), 94, 0.92),
            ("gpu-memory-used", "GPU Memory Used", "gpu", Some("mb"), 90, 0.92),
            ("gpu-memory-load", "GPU Memory Load", "gpu", Some("pct"), 86, 0.90),
            ("gpu-temperature", "GPU Temp", "gpu", Some("c"), 96, 0.92),
            ("gpu-power-draw", "GPU Power", "gpu", Some("w"), 84, 0.90),
            ("fan-rpm", "GPU Fan", "gpu", Some("pct"), 76, 0.88),
            ("disk-read-throughput", "Disk Read", "disk", Some("mbps"), 82, 0.83),
            ("disk-write-throughput", "Disk Write", "disk", Some("mbps"), 82, 0.83),
            ("disk-temperature", "Disk Temp", "disk", Some("c"), 72, 0.74),
            (
                "network-receive-throughput",
                "Network Receive",
                "network",
                Some("mbps"),
                80,
                0.84,
            ),
            (
                "network-transmit-throughput",
                "Network Transmit",
                "network",
                Some("mbps"),
                80,
                0.84,
            ),
            (
                "motherboard-temperature",
                "Motherboard Temp",
                "motherboard",
                Some("c"),
                68,
                0.76,
            ),
        ];
        let sensors: Vec<TelemetrySensor> = sensor_specs
            .iter()
            .map(|(id, label, category, unit, priority, reliability_score)| TelemetrySensor {
                id: (*id).to_string(),
                label: (*label).to_string(),
                category: (*category).to_string(),
                unit: unit.map(str::to_string),
                priority: *priority,
                reliability_score: *reliability_score,
                source: "native".to_string(),
                provider: "test".to_string(),
                supported: true,
                note: "ok".to_string(),
                sampling_rate_ms: SAMPLE_INTERVAL_MS,
            })
            .collect();
        let metrics = sensors
            .iter()
            .map(|sensor| HostMetricReading {
                id: sensor.id.clone(),
                sensor_id: sensor.id.clone(),
                title: sensor.label.clone(),
                value: Some(10.0),
                unit: sensor.unit.clone(),
                hint: "ok".to_string(),
                status: "ok".to_string(),
            })
            .collect();

        HostMetricsSnapshot {
            metrics,
            sensors,
            capabilities: vec![
                capability("cpu", true, "sysinfo", "native", "ok"),
                capability("memory", true, "sysinfo", "native", "ok"),
                capability("gpu", true, "nvidia-smi", "native", "ok"),
                capability("disk", true, "perf", "native", "ok"),
                capability("network", true, "perf", "native", "ok"),
                capability("motherboard", true, "ohm", "native", "ok"),
            ],
            data_confidence: DataConfidence {
                score: 0.9,
                label: "high".to_string(),
                source_label: "Native host telemetry".to_string(),
            },
            sampling_rate_ms: SAMPLE_INTERVAL_MS,
            collected_at: 1_710_000_000_000,
            host_label: "halo-host".to_string(),
            source: "tauri".to_string(),
        }
    }

    #[test]
    fn snapshot_contract_accepts_valid_snapshot() {
        let snapshot = base_snapshot();
        assert!(validate_snapshot_contract(&snapshot).is_ok());
    }

    #[test]
    fn snapshot_contract_rejects_unknown_sensor_reference() {
        let mut snapshot = base_snapshot();
        snapshot.metrics[0].sensor_id = "missing-sensor".to_string();
        assert!(validate_snapshot_contract(&snapshot).is_err());
    }

    #[test]
    fn data_confidence_penalizes_missing_capabilities() {
        let sensors = vec![TelemetrySensor {
            id: "cpu-usage".to_string(),
            label: "CPU Usage".to_string(),
            category: "cpu".to_string(),
            unit: Some("pct".to_string()),
            priority: 100,
            reliability_score: 0.95,
            source: "native".to_string(),
            provider: "sysinfo".to_string(),
            supported: true,
            note: "ok".to_string(),
            sampling_rate_ms: SAMPLE_INTERVAL_MS,
        }];
        let capabilities = vec![
            capability("cpu", true, "sysinfo", "native", "ok"),
            capability("memory", false, "none", "native", "missing"),
        ];

        let confidence = build_data_confidence(&sensors, &capabilities);
        assert_eq!(confidence.label, "low");
        assert!(confidence.score < 0.6);
    }
}
