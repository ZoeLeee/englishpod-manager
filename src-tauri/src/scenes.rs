/// Canonical scene labels in display order.
#[cfg(test)]
pub const SCENE_ORDER: &[&str] = &[
    "职场与商务办公",
    "购物与生活服务",
    "餐饮与下厨",
    "出行与旅游住宿",
    "居家与房屋家务",
    "医疗健康与急救",
    "社交情感与家庭",
    "文娱运动与节日",
    "校园与自我成长",
    "时事财经与科普",
];

const WORKPLACE_IDS: &[u32] = &[
    4, 7, 10, 13, 21, 27, 42, 47, 57, 59, 62, 63, 65, 66, 68, 72, 105, 108, 113, 116, 152, 173,
    186, 188, 195, 205, 209, 235, 238, 241, 244, 247, 250, 253, 256, 259, 262, 268, 269, 271, 274,
    277, 280, 283, 286, 289, 292, 295, 298, 307, 310, 311, 313, 315, 316, 317, 322, 325, 328, 331,
    334,
];

const SHOPPING_SERVICE_IDS: &[u32] = &[
    1, 14, 32, 38, 51, 70, 81, 83, 106, 112, 122, 132, 134, 137, 140, 159, 165, 171, 172, 174, 178,
    189, 196, 201, 203, 207, 229, 231, 232, 245, 251, 267, 270, 276, 278, 284, 285, 290, 299, 314,
    327, 332, 355, 356, 357,
];

const DINING_FOOD_IDS: &[u32] = &[
    24, 52, 53, 69, 107, 143, 168, 190, 194, 200, 215, 216, 249, 254, 291, 293, 296, 297, 303, 309,
    312, 321, 324, 329, 338, 341, 343, 346, 361,
];

const TRAVEL_TRANSPORT_IDS: &[u32] = &[
    3, 6, 16, 43, 58, 89, 97, 100, 138, 167, 202, 221, 243, 246, 266, 323, 344, 347,
];

const HOME_HOUSING_IDS: &[u32] = &[
    12, 86, 124, 133, 149, 150, 176, 183, 193, 206, 220, 230, 236, 237, 240, 248, 265, 272, 275,
    304, 308, 363, 364, 365,
];

const HEALTH_MEDICAL_IDS: &[u32] = &[
    2, 20, 46, 75, 84, 115, 125, 130, 145, 160, 166, 187, 192, 197, 198, 199, 234, 252, 264, 318,
    333, 345, 348, 349, 351,
];

const SOCIAL_FAMILY_IDS: &[u32] = &[
    8, 11, 15, 17, 23, 28, 30, 31, 35, 36, 39, 40, 44, 45, 49, 50, 54, 60, 64, 73, 74, 80, 82, 88,
    90, 95, 98, 103, 109, 117, 118, 128, 131, 135, 141, 147, 148, 153, 164, 170, 184, 210, 212, 213,
    214, 218, 219, 223, 227, 255, 258, 261, 281, 287, 300, 306, 319, 350, 358, 362,
];

const ENTERTAINMENT_SPORTS_IDS: &[u32] = &[
    5, 9, 19, 22, 26, 33, 37, 41, 48, 55, 61, 67, 71, 77, 79, 85, 87, 91, 92, 93, 96, 99, 101, 104,
    111, 114, 119, 120, 123, 126, 127, 136, 139, 142, 154, 155, 156, 157, 158, 161, 169, 175, 177,
    179, 180, 181, 182, 185, 191, 211, 228, 239, 242, 257, 273, 288, 301, 302, 305, 330, 335, 336,
    337, 340,
];

const EDUCATION_IDS: &[u32] = &[76, 110, 294, 320, 326, 339, 342, 353, 354];

const SOCIETY_FINANCE_IDS: &[u32] = &[
    18, 25, 29, 34, 56, 78, 94, 102, 121, 129, 144, 146, 151, 162, 163, 204, 208, 217, 222, 224,
    225, 226, 233, 260, 263, 279, 282, 352, 359, 360,
];

const SCENE_TABLES: &[(&str, &[u32])] = &[
    ("职场与商务办公", WORKPLACE_IDS),
    ("购物与生活服务", SHOPPING_SERVICE_IDS),
    ("餐饮与下厨", DINING_FOOD_IDS),
    ("出行与旅游住宿", TRAVEL_TRANSPORT_IDS),
    ("居家与房屋家务", HOME_HOUSING_IDS),
    ("医疗健康与急救", HEALTH_MEDICAL_IDS),
    ("社交情感与家庭", SOCIAL_FAMILY_IDS),
    ("文娱运动与节日", ENTERTAINMENT_SPORTS_IDS),
    ("校园与自我成长", EDUCATION_IDS),
    ("时事财经与科普", SOCIETY_FINANCE_IDS),
];

/// Classify a lesson into a practical scenario using its official lesson number,
/// falling back to title keywords for any custom/extra lessons.
pub fn classify_lesson_scene(lesson_num: u32, title: &str) -> String {
    for (scene, ids) in SCENE_TABLES {
        if ids.contains(&lesson_num) {
            return (*scene).to_string();
        }
    }

    let lower = title.to_ascii_lowercase();
    if lower.starts_with("the office")
        || lower.contains("interview")
        || lower.contains("presentation")
        || lower.contains("office")
        || lower.contains("meeting")
        || lower.contains("salary")
        || lower.contains("budget")
    {
        return "职场与商务办公".to_string();
    }
    if lower.contains("restaurant")
        || lower.contains("food")
        || lower.contains("dinner")
        || lower.contains("breakfast")
        || lower.contains("cooking")
        || lower.contains("cake")
    {
        return "餐饮与下厨".to_string();
    }
    if lower.contains("hotel")
        || lower.contains("airport")
        || lower.contains("flight")
        || lower.contains("travel")
        || lower.contains("train")
        || lower.contains("directions")
    {
        return "出行与旅游住宿".to_string();
    }
    if lower.contains("doctor")
        || lower.contains("dentist")
        || lower.contains("pharmacy")
        || lower.contains("emergency")
        || lower.contains("first aid")
        || lower.contains("sick")
    {
        return "医疗健康与急救".to_string();
    }
    if lower.contains("buy")
        || lower.contains("shop")
        || lower.contains("bank")
        || lower.contains("post office")
        || lower.contains("support")
    {
        return "购物与生活服务".to_string();
    }
    if lower.contains("university")
        || lower.contains("college")
        || lower.contains("school")
        || lower.contains("library")
    {
        return "校园与自我成长".to_string();
    }
    if lower.starts_with("global view") {
        return "时事财经与科普".to_string();
    }
    if lower.starts_with("the weekend") {
        return "文娱运动与节日".to_string();
    }
    if lower.starts_with("daily life") {
        return "居家与房屋家务".to_string();
    }

    "其他场景".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn all_365_lessons_are_uniquely_classified() {
        let mut seen = HashSet::new();
        for (scene, ids) in SCENE_TABLES {
            assert!(SCENE_ORDER.contains(scene));
            for &id in *ids {
                assert!(
                    seen.insert(id),
                    "Duplicate lesson id {} in scene {}",
                    id,
                    scene
                );
            }
        }
        assert_eq!(seen.len(), 365);
        for id in 1..=365 {
            assert!(seen.contains(&id), "Missing lesson id {}", id);
            let scene = classify_lesson_scene(id, "");
            assert!(SCENE_ORDER.contains(&scene.as_str()));
        }
    }
}
