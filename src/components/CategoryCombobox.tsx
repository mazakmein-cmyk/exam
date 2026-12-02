import * as React from "react"
import { Check, ChevronsUpDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import { orderExamCategories, useExamCategories } from "@/hooks/use-exam-categories"
import { groupCategories } from "@/lib/examGroups"

type Props = {
    value: string
    onChange: (value: string) => void
}

export function CategoryCombobox({ value, onChange }: Props) {
    const [open, setOpen] = React.useState(false)
    const [search, setSearch] = React.useState("")
    // Live admin-managed list (falls back to the bundled constant internally).
    const { categories, categoryRows, groups, groupsKnown } = useExamCategories()

    // Custom filter function
    const filteredCategories = React.useMemo(() => {
        if (!search) return categories

        const lowerSearch = search.toLowerCase()

        // Split into startsWith and contains (but not startsWith)
        const startsWith = categories.filter(c =>
            c.toLowerCase().startsWith(lowerSearch)
        )
        const contains = categories.filter(c =>
            c.toLowerCase().includes(lowerSearch) && !c.toLowerCase().startsWith(lowerSearch)
        )

        return [...startsWith, ...contains]
    }, [search, categories])

    // With nothing typed, the list reads by exam group in the admin's order, so
    // a creator after "SBI SO" looks under Banking & Insurance instead of down
    // one long list. A group with no categories has nothing to pick and is
    // left out. Typing switches back to the flat list above, where the best
    // match comes first wherever it is filed. Without the migration there are
    // no groups, this stays null, and the list is exactly what it was. The
    // same when the read knows groups but files nothing under one: a lone
    // "Others" heading over every name would say nothing (the library offers
    // no group filter then either).
    const sections = React.useMemo(() => {
        if (!groupsKnown || groups.length === 0) return null
        const filled = groupCategories(categoryRows, groups)
            .filter((section) => section.categories.length > 0)
            .map((section) => ({
                group: section.group,
                names: orderExamCategories(section.categories.map((row) => row.name)),
            }))
        return filled.length > 0 ? filled : null
    }, [groupsKnown, categoryRows, groups])

    const renderOption = (framework: string) => (
        <CommandItem
            key={framework}
            value={framework}
            onSelect={(currentValue) => {
                onChange(currentValue === value ? "" : currentValue)
                setOpen(false)
                setSearch("")
            }}
        >
            <Check
                className={cn(
                    "mr-2 h-4 w-4",
                    value === framework ? "opacity-100" : "opacity-0"
                )}
            />
            {framework}
        </CommandItem>
    )

    return (
        <Popover open={open} onOpenChange={setOpen} modal={true}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between"
                >
                    {value
                        ? categories.find((framework) => framework === value) ?? value
                        : <span className="text-muted-foreground/50">Select category...</span>}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-full p-0" align="start">
                <Command shouldFilter={false}>
                    <CommandInput
                        placeholder="Search category..."
                        value={search}
                        onValueChange={setSearch}
                    />
                    <CommandList>
                        <CommandEmpty>No category found.</CommandEmpty>
                        {sections && !search ? (
                            sections.map((section) => (
                                <CommandGroup key={section.group.id} heading={section.group.name}>
                                    {section.names.map((name) => renderOption(name))}
                                </CommandGroup>
                            ))
                        ) : (
                            <CommandGroup>
                                {filteredCategories.map((framework) => renderOption(framework))}
                            </CommandGroup>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}
